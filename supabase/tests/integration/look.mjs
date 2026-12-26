// End-to-end check for the C7 look Edge Function against the real local Supabase stack.
// It proves the function loads in the Edge Runtime, enforces auth/consent/step access and returns
// server-authored copy. No provider call is made: provider behaviour is covered by the handler
// tests, and a real provider run still needs the 100-photo acceptance set and credentials.

import {
  connect,
  createConfirmedUser,
  expect,
  expectStatus,
  randomUUID,
  signIn,
} from './_supabase.mjs';

const client = connect();
const { serviceKey, request, rpc } = client;

const owner = await createConfirmedUser(client, `qa-look-owner-${randomUUID()}@example.com`);
const outsider = await createConfirmedUser(client, `qa-look-outsider-${randomUUID()}@example.com`);
const ownerToken = await signIn(client, owner.email, owner.password);
const outsiderToken = await signIn(client, outsider.email, outsider.password);

const homeResponse = await rpc('create_household', {
  token: ownerToken,
  body: { household_name: 'QA Look Home' },
});
expectStatus(homeResponse, [200, 201], 'create household for look');
const homeId = homeResponse.json;

const otherResponse = await rpc('create_household', {
  token: outsiderToken,
  body: { household_name: 'QA Look Elsewhere' },
});
expectStatus(otherResponse, [200, 201], 'create outsider household for look');

const dishResponse = await rpc('create_recipe', {
  key: serviceKey,
  token: serviceKey,
  body: {
    actor: owner.id,
    household: homeId,
    dish_name: 'QA Look Chicken',
    serving_count: 2,
    total_minutes: 20,
    ingredient_list: [{ id: 'oil', name: 'Oil', quantity: 1, unit: 'tbsp', estimated: false }],
    step_list: [{ id: 'sear', text: 'Sear the chicken.', lookFor: 'Golden brown.' }],
    source: null,
    photo: null,
  },
});
expectStatus(dishResponse, [200, 201], 'service role create_recipe for look');
const dishId = dishResponse.json;

const recipe = await rpc('get_recipe', { token: ownerToken, body: { dish: dishId } });
expectStatus(recipe, 200, 'owner reads recipe for look');
const versionId = recipe.json?.version?.id;
expect(typeof versionId === 'string', `recipe version missing: ${recipe.text}`);

const functionPath = '/functions/v1/look';
const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x0c, 0xff, 0xd9]);
const baseRequest = {
  versionId,
  stepId: 'sear',
  jpeg: validJpeg.toString('base64'),
  consent: true,
};

const unauthorized = await request(functionPath, {
  method: 'POST',
  body: baseRequest,
});
expectStatus(unauthorized, 401, 'look requires a bearer token');

const noConsent = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: { ...baseRequest, consent: false },
});
expectStatus(noConsent, 400, 'look requires explicit consent');

const unknownStep = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: { ...baseRequest, stepId: 'missing-step' },
});
expectStatus(unknownStep, 404, 'look rejects an unknown step');

const outsiderLook = await request(functionPath, {
  method: 'POST',
  token: outsiderToken,
  body: baseRequest,
});
expectStatus(outsiderLook, 404, 'outsider cannot assess another household version');

const badPhoto = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: { ...baseRequest, jpeg: Buffer.from('not a jpeg').toString('base64') },
});
expectStatus(badPhoto, 200, 'bad photo returns a clear retry answer');
expect(badPhoto.json?.verdict === 'unclear', `bad photo should be unclear: ${badPhoto.text}`);
expect(
  typeof badPhoto.json?.headline === 'string' &&
    typeof badPhoto.json?.detail === 'string' &&
    !/safe to eat/i.test(`${badPhoto.json.headline} ${badPhoto.json.detail}`),
  `look copy must be server-authored and never claim safe to eat: ${badPhoto.text}`,
);

console.log('C7 look Edge Function checks passed.');
