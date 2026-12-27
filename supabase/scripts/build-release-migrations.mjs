
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const NL = String.fromCharCode(10);
const templatesDir = 'supabase/release_templates';
const migrationsDir = 'supabase/migrations';

function read(path) {
  return readFileSync(path, 'utf8');
}

function extractFunction(source, name, endMarker) {
  const start = source.indexOf('create or replace function public.' + name + '(');
  if (start < 0) throw new Error('Function start not found: ' + name);
  const end = source.indexOf(endMarker, start);
  if (end < 0) throw new Error('Function end marker not found: ' + name);
  return source.slice(start, end).trimEnd();
}

function buildTonightPick() {
  const source = read('supabase/migrations/20261226182000_tonight_and_shopping_scale_compatibility.sql');
  const block = extractFunction(source, 'tonight_pick', NL + 'revoke all on function public.tonight_pick(');
  const needle = [
    'where d.household_id = p_household',
    "      and not (d.id = any(coalesce(p_exclude_dishes, '{}'::uuid[])))",
  ].join(NL);
  if (!block.includes(needle)) throw new Error('tonight_pick filter anchor missing');
  const replacement = [
    'where d.household_id = p_household',
    '      and d.deleted_at is null',
    "      and not (d.id = any(coalesce(p_exclude_dishes, '{}'::uuid[])))",
  ].join(NL);
  return block.replace(needle, replacement);
}

function buildExportAccountData() {
  const source = read('supabase/migrations/20261226163000_performance_indexes.sql');
  let block = extractFunction(source, 'export_account_data', NL + '-- 4. Rate limited public RPCs');
  const returnNeedle = ['', '  return data;', 'end;', '$$;'].join(NL);
  if (!block.includes(returnNeedle)) throw new Error('export_account_data return anchor missing');
  const addition = [
    "  if to_regclass('public.dishlists') is not null then",
    '    execute $q$',
    '      select jsonb_build_object(',
    "        'dishlists', coalesce((",
    '          select jsonb_agg(jsonb_build_object(',
    "            'id', l.id, 'householdId', l.household_id, 'name', l.name,",
    "            'createdBy', l.created_by, 'createdAt', l.created_at, 'updatedAt', l.updated_at",
    '          ) order by l.household_id, l.id)',
    '          from public.dishlists l where l.household_id = any($1)',
    "        ), '[]'::jsonb),",
    "        'dishlistDishes', coalesce((",
    '          select jsonb_agg(jsonb_build_object(',
    "            'dishlistId', dd.dishlist_id, 'dishId', dd.dish_id,",
    "            'addedBy', dd.added_by, 'addedAt', dd.added_at",
    '          ) order by dd.dishlist_id, dd.dish_id)',
    '          from public.dishlist_dishes dd where dd.household_id = any($1)',
    "        ), '[]'::jsonb)",
    '      )',
    '    $q$ into extra using member_of;',
    '    data := data || extra;',
    '  end if;',
    '',
  ].join(NL);
  block = block.replace(returnNeedle, () => addition + returnNeedle);
  return block;
}

function sqlText(value) {
  if (typeof value !== 'string') throw new Error('expected text');
  return "'" + value.split("'").join("''") + "'";
}

function buildStarterRows() {
  const recipes = JSON.parse(read('content/starter-recipes.json'));
  if (!Array.isArray(recipes) || recipes.length !== 20) {
    throw new Error('Expected 20 starter recipes, got ' + (Array.isArray(recipes) ? recipes.length : typeof recipes));
  }
  const units = new Set(['g', 'ml', 'tsp', 'tbsp', 'piece', 'clove', 'pinch', 'to_taste']);
  const ingredientKeys = new Set(['id', 'name', 'quantity', 'unit', 'estimated']);
  const stepKeys = new Set(['id', 'text', 'why', 'timerSeconds', 'lookFor', 'safetyNote']);
  const slugs = new Set();
  const rows = [];
  for (let index = 0; index < recipes.length; index += 1) {
    const recipe = recipes[index];
    if (!recipe || typeof recipe !== 'object' || Array.isArray(recipe)) throw new Error('Bad starter recipe at ' + index);
    if (typeof recipe.slug !== 'string' || recipe.slug.length === 0 || !/^[a-z0-9-]+$/.test(recipe.slug) || slugs.has(recipe.slug)) {
      throw new Error('Bad starter slug at ' + index);
    }
    slugs.add(recipe.slug);
    if (typeof recipe.name !== 'string' || recipe.name.trim() === '') throw new Error('Missing starter name: ' + recipe.slug);
    if (!Number.isInteger(recipe.servings) || recipe.servings < 1 || recipe.servings > 1000) throw new Error('Bad servings: ' + recipe.slug);
    if (!Number.isInteger(recipe.minutes) || recipe.minutes < 1 || recipe.minutes > 1440) throw new Error('Bad minutes: ' + recipe.slug);
    if (!Array.isArray(recipe.ingredients) || !Array.isArray(recipe.steps) || recipe.steps.length === 0) throw new Error('Bad body: ' + recipe.slug);
    const ingredientIds = new Set();
    for (const item of recipe.ingredients) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Bad ingredient: ' + recipe.slug);
      if (Object.keys(item).some((key) => !ingredientKeys.has(key))) throw new Error('Bad ingredient keys: ' + recipe.slug);
      if (typeof item.id !== 'string' || item.id.trim() === '' || ingredientIds.has(item.id)) throw new Error('Bad ingredient id: ' + recipe.slug);
      ingredientIds.add(item.id);
      if (typeof item.name !== 'string' || item.name.trim() === '') throw new Error('Bad ingredient name: ' + recipe.slug);
      if (typeof item.unit !== 'string' || !units.has(item.unit)) throw new Error('Bad ingredient unit: ' + recipe.slug);
      if (typeof item.estimated !== 'boolean') throw new Error('Bad estimated flag: ' + recipe.slug);
      if (item.quantity !== null && (typeof item.quantity !== 'number' || !(item.quantity > 0))) throw new Error('Bad quantity: ' + recipe.slug);
      if (item.unit === 'to_taste' && item.quantity !== null) throw new Error('to_taste needs null quantity: ' + recipe.slug);
    }
    const stepIds = new Set();
    for (const step of recipe.steps) {
      if (!step || typeof step !== 'object' || Array.isArray(step)) throw new Error('Bad step: ' + recipe.slug);
      if (Object.keys(step).some((key) => !stepKeys.has(key))) throw new Error('Bad step keys: ' + recipe.slug);
      if (typeof step.id !== 'string' || step.id.trim() === '' || stepIds.has(step.id)) throw new Error('Bad step id: ' + recipe.slug);
      stepIds.add(step.id);
      if (typeof step.text !== 'string' || step.text.trim() === '') throw new Error('Bad step text: ' + recipe.slug);
      if (step.timerSeconds !== undefined && (!Number.isInteger(step.timerSeconds) || step.timerSeconds < 1)) throw new Error('Bad timer: ' + recipe.slug);
      for (const field of ['why', 'lookFor', 'safetyNote']) {
        if (step[field] !== undefined && (typeof step[field] !== 'string' || step[field].trim() === '')) throw new Error('Bad ' + field + ': ' + recipe.slug);
      }
    }
    const body = JSON.stringify({
      name: recipe.name,
      servings: recipe.servings,
      minutes: recipe.minutes,
      ingredients: recipe.ingredients,
      steps: recipe.steps,
    });
    const tag = '$starter_' + index + '$';
    if (body.includes(tag)) throw new Error('Dollar quote conflict: ' + recipe.slug);
    rows.push('  (' + sqlText(recipe.slug) + ', ' + (index + 1) + ', ' + tag + body + tag + '::jsonb)');
  }
  return rows.join(',' + NL);
}

function writeMigration(templateName, outputName, replacements) {
  let content = read(templatesDir + '/' + templateName);
  for (const entry of replacements) {
    if (!content.includes(entry.marker)) throw new Error('Marker missing in ' + templateName + ': ' + entry.marker);
    content = content.split(entry.marker).join(entry.value);
  }
  mkdirSync(migrationsDir, { recursive: true });
  writeFileSync(migrationsDir + '/' + outputName, content);
  console.log('Wrote ' + outputName + ' (' + content.length + ' bytes)');
}

writeMigration('20261226187000_release_recipe_lifecycle.sql', '20261226187000_release_recipe_lifecycle.sql', [
  { marker: '-- __TONIGHT_PICK__', value: buildTonightPick() },
]);
writeMigration('20261226187100_release_shopping_dishlists.sql', '20261226187100_release_shopping_dishlists.sql', [
  { marker: '-- __EXPORT_ACCOUNT_DATA__', value: buildExportAccountData() },
]);
writeMigration('20261226187200_starter_recipes.template.sql', '20261226187200_starter_recipes.sql', [
  { marker: '-- __STARTER_ROWS__', value: buildStarterRows() },
]);
