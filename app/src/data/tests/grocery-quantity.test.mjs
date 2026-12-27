import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canMergeAmount,
  combineAmountText,
  formatShoppingQuantity,
  parseGroceryQuantity,
  parseShoppingAmountParts,
} from '../grocery/quantity.ts';

test('natural metric, imperial, count and container quantities parse', () => {
  const cases = [
    ['2kg potatoes', 'potatoes', 2, 'g', 2000, '2 kg'],
    ['500g chicken breast', 'chicken breast', 500, 'g', 500, '500 g'],
    ['6 eggs', 'eggs', 6, 'piece', 6, '6'],
    ['2 bottles of milk', 'milk', 2, 'bottle', 2, '2 bottles'],
    ['1.5 litres water', 'water', 1.5, 'ml', 1500, '1.5 L'],
    ['250 ml cream', 'cream', 250, 'ml', 250, '250 ml'],
    ['3 cans chopped tomatoes', 'chopped tomatoes', 3, 'can', 3, '3 cans'],
    ['half a kilo of onions', 'onions', 0.5, 'g', 500, '500 g'],
    ['2 packs pasta', 'pasta', 2, 'pack', 2, '2 packs'],
    ['1 dozen eggs', 'eggs', 1, 'dozen', 1, '1 dozen'],
    ['1 1/2 cups flour', 'flour', 1.5, 'ml', 360, '360 ml'],
    ['½ cup milk', 'milk', 0.5, 'ml', 120, '120 ml'],
    ['2 tbsp olive oil', 'olive oil', 2, 'tbsp', 2, '2 tbsp'],
    ['1 tsp salt', 'salt', 1, 'tsp', 1, '1 tsp'],
    ['3 cloves garlic', 'garlic', 3, 'clove', 3, '3 cloves'],
    ['a pinch of salt', 'salt', 1, 'pinch', 1, '1 pinch'],
    ['4 oz cheddar', 'cheddar', 4, 'g', 113.398, '113.398 g'],
    ['1 lb carrots', 'carrots', 1, 'g', 453.592, '453.592 g'],
    ['1 pint milk', 'milk', 1, 'ml', 568.261, '568.261 ml'],
    ['2 bunches parsley', 'parsley', 2, 'bunch', 2, '2 bunches'],
    ['1 loaf bread', 'bread', 1, 'loaf', 1, '1 loaf'],
    ['2 loaves bread', 'bread', 2, 'loaf', 2, '2 loaves'],
    ['2 punnets strawberries', 'strawberries', 2, 'punnet', 2, '2 punnets'],
    ['3 slices ham', 'ham', 3, 'slice', 3, '3 slices'],
    ['1 head garlic', 'garlic', 1, 'head', 1, '1 head'],
    ['2 jars jam', 'jam', 2, 'jar', 2, '2 jars'],
    ['3 tins tuna', 'tuna', 3, 'can', 3, '3 cans'],
    ['one onion', 'onion', 1, 'piece', 1, '1'],
    ['two apples', 'apples', 2, 'piece', 2, '2'],
    ['half a dozen eggs', 'eggs', 0.5, 'piece', 6, '6'],
    ['half dozen eggs', 'eggs', 0.5, 'piece', 6, '6'],
    ['one dozen eggs', 'eggs', 1, 'dozen', 1, '1 dozen'],
    ['potatoes 2kg', 'potatoes', 2, 'g', 2000, '2 kg'],
    ['1.5l water', 'water', 1.5, 'ml', 1500, '1.5 L'],
    ['500 ml milk', 'milk', 500, 'ml', 500, '500 ml'],
  ];
  for (const [input, query, rawQuantity, unit, quantity, display] of cases) {
    const parsed = parseGroceryQuantity(input);
    assert.equal(parsed.query, query, `query for ${input}`);
    assert.equal(parsed.unit, unit, `unit for ${input}`);
    assert.equal(parsed.quantity, quantity, `quantity for ${input}`);
    assert.equal(parsed.display, display, `display for ${input}`);
    assert.equal(parsed.hasQuantity, true, `hasQuantity for ${input}`);
    assert.ok(parsed.quantity !== null);
  }
});

test('ambiguous product-name numbers are not treated as purchase quantities', () => {
  const percent = parseGroceryQuantity('2% milk');
  assert.equal(percent.quantity, null);
  assert.equal(percent.hasQuantity, false);
  assert.equal(percent.protectedNumber, true);
  assert.equal(percent.query, '2% milk');
  const sevenUp = parseGroceryQuantity('7-up');
  assert.equal(sevenUp.quantity, null);
  assert.equal(sevenUp.hasQuantity, false);
  const twoInOne = parseGroceryQuantity('2-in-1 shampoo');
  assert.equal(twoInOne.quantity, null);
  assert.equal(twoInOne.hasQuantity, false);
  const grains = parseGroceryQuantity('7 grain bread');
  assert.equal(grains.quantity, null);
  const no5 = parseGroceryQuantity('No. 5 sauce');
  assert.equal(no5.quantity, null);
});

test('invalid, negative, zero and excessive quantities are reported honestly', () => {
  assert.equal(parseGroceryQuantity('-2 apples').note, 'invalid-quantity');
  assert.equal(parseGroceryQuantity('-2 apples').quantity, null);
  assert.equal(parseGroceryQuantity('0 apples').note, 'invalid-quantity');
  assert.equal(parseGroceryQuantity('0 apples').quantity, null);
  assert.equal(parseGroceryQuantity('1000001 apples').note, 'too-large');
  assert.equal(parseGroceryQuantity('1000001 apples').quantity, null);
  assert.equal(parseGroceryQuantity('999999999999999999999 apples').note, 'too-large');
  assert.equal(parseGroceryQuantity('abc').quantity, null);
  const blank = parseGroceryQuantity('   ');
  assert.equal(blank.query, '');
  assert.equal(blank.hasQuantity, false);
  // A quantity with no item keeps the raw query so the UI can ask for the item name.
  const quantityOnly = parseGroceryQuantity('2 kg');
  assert.equal(quantityOnly.hasQuantity, true);
  assert.equal(quantityOnly.quantity, 2000);
  assert.equal(quantityOnly.unit, 'g');
});

test('unambiguous decimal, fraction and spacing variants are normalised', () => {
  assert.equal(parseGroceryQuantity('2  kg   potatoes').quantity, 2000);
  assert.equal(parseGroceryQuantity('2 KG POTATOES').unit, 'g');
  assert.equal(parseGroceryQuantity('1/2 kg rice').quantity, 500);
  assert.equal(parseGroceryQuantity('1.25kg flour').quantity, 1250);
  assert.equal(parseGroceryQuantity('2.5 litres milk').quantity, 2500);
  assert.equal(parseGroceryQuantity('half a litre of milk').quantity, 500);
  assert.equal(parseGroceryQuantity('quarter of a kilo of flour').quantity, 250);
});

test('amount parts combine compatible units and keep incompatible ones side by side', () => {
  assert.equal(formatShoppingQuantity(2, 'bottle'), '2 bottles');
  assert.equal(formatShoppingQuantity(1, 'loaf'), '1 loaf');
  assert.equal(formatShoppingQuantity(2, 'loaf'), '2 loaves');
  assert.equal(formatShoppingQuantity(1, 'dozen'), '1 dozen');
  assert.equal(formatShoppingQuantity(2, 'dozen'), '2 dozen');
  assert.equal(formatShoppingQuantity(null, 'to_taste'), 'to taste');

  assert.equal(combineAmountText('6', 6, 'piece'), '12');
  assert.equal(combineAmountText('4 + 200 g', 1, 'piece'), '5 + 200 g');
  assert.equal(combineAmountText('2', 200, 'g'), '2 + 200 g');
  assert.equal(combineAmountText('500 g', 500, 'g'), '1 kg');
  assert.equal(combineAmountText('500 g', 0.5, 'g'), '500.5 g');
  assert.equal(combineAmountText('2 cloves', 2, 'clove'), '4 cloves');
  assert.equal(combineAmountText('', 2, 'can'), '2 cans');
  assert.equal(combineAmountText('to taste', 1, 'pinch'), '1 pinch + to taste');
  assert.equal(combineAmountText('about 2', 1, 'piece'), 'about 3');
  assert.equal(combineAmountText('not a number', 1, 'piece'), undefined);

  assert.deepEqual(parseShoppingAmountParts('4 + 200 g'), [
    { quantity: 4, unit: 'piece', estimated: false },
    { quantity: 200, unit: 'g', estimated: false },
  ]);
  assert.deepEqual(parseShoppingAmountParts('1.6 kg'), [
    { quantity: 1600, unit: 'g', estimated: false },
  ]);
  assert.deepEqual(parseShoppingAmountParts('to taste'), [
    { quantity: null, unit: 'to_taste' },
  ]);

  assert.equal(canMergeAmount('6', 6, 'piece'), true);
  assert.equal(canMergeAmount('2', 200, 'g'), false);
  assert.equal(canMergeAmount('4 + 200 g', 1, 'piece'), false);
});
