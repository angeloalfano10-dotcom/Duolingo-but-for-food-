// Curated, locally bundled grocery catalogue source and deterministic builder.
//
// This file is original editorial data compiled for Butterthumb (see content/grocery/PROVENANCE.md).
// Items are genuinely distinct groceries or household products; aliases, regional names and
// plurals are metadata on one canonical item rather than duplicate entries. The builder is
// deterministic: the same source always produces the same ids, ordering and metadata.
// Run `node --test app/src/data/tests/grocery-catalogue.test.mjs` to validate the build.

import type {
  Aisle,
  GroceryCategory,
  GroceryItem,
  ShoppingUnit,
} from './types.ts';
import {
  normalizeTerm,
  pluralizeTerm,
  singularizeTerm,
  slugifyTerm,
  stableHash,
} from './normalize.ts';

export interface RawSeedItem {
  name: string;
  category: GroceryCategory;
  subcategory?: string;
  aisle?: Aisle;
  unit?: ShoppingUnit;
  popularity?: number;
  cuisine?: string;
  aliases?: string[];
}

const DEFAULT_AISLE: Record<GroceryCategory, Aisle> = {
  produce: 'Veg & herbs',
  meat_poultry: 'Fish & meat',
  seafood: 'Fish & meat',
  dairy_eggs: 'Dairy',
  bakery: 'Bakery',
  grains_pasta: 'Cupboard',
  beans_legumes: 'Cupboard',
  herbs_spices: 'Spice',
  oils_sauces: 'Cupboard',
  baking: 'Cupboard',
  nuts_seeds: 'Cupboard',
  breakfast: 'Cupboard',
  snacks: 'Cupboard',
  canned: 'Cupboard',
  frozen: 'Frozen',
  plant_based: 'Cupboard',
  drinks: 'Drinks',
  international: 'Cupboard',
  cleaning: 'Household',
  kitchen_consumables: 'Household',
  toiletries_household: 'Household',
};

const DEFAULT_UNIT: Record<GroceryCategory, ShoppingUnit> = {
  produce: 'piece',
  meat_poultry: 'g',
  seafood: 'g',
  dairy_eggs: 'g',
  bakery: 'piece',
  grains_pasta: 'g',
  beans_legumes: 'can',
  herbs_spices: 'g',
  oils_sauces: 'bottle',
  baking: 'g',
  nuts_seeds: 'g',
  breakfast: 'g',
  snacks: 'pack',
  canned: 'can',
  frozen: 'g',
  plant_based: 'pack',
  drinks: 'bottle',
  international: 'pack',
  cleaning: 'bottle',
  kitchen_consumables: 'pack',
  toiletries_household: 'pack',
};

/** Splits compact editorial lists (one item per line). */
function lines(text: string): string[] {
  return text.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
}

function titleCase(raw: string): string {
  const value = raw.trim().replace(/\s+/g, ' ');
  if (!value) return value;
  // Keep capitals in acronyms and proper nouns typed in the source (e.g. "Parmigiano Reggiano").
  if (/[A-Z]/.test(value.slice(1))) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function hashString(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (Math.imul(31, hash) + text.charCodeAt(i)) | 0;
  return Math.abs(hash);
}

const rawItems: RawSeedItem[] = [];

function add(
  category: GroceryCategory,
  name: string,
  options: Partial<Omit<RawSeedItem, 'name' | 'category'>> = {},
): void {
  const clean = titleCase(name);
  if (!clean) return;
  rawItems.push({ name: clean, category, ...options });
}

function addList(
  category: GroceryCategory,
  text: string,
  options: Partial<Omit<RawSeedItem, 'name' | 'category'>> = {},
): void {
  for (const line of lines(text)) add(category, line, options);
}

// ---------------------------------------------------------------------------------------------
// Produce (fruit, vegetables, fresh herbs, mushrooms, sprouts, potatoes)
// ---------------------------------------------------------------------------------------------

addList('produce', `
Tomato
Onion
Potato
Apple
Apricot
Avocado
Banana
Blackberry
Blackcurrant
Blueberry
Boysenberry
Cherry
Clementine
Coconut
Cranberry
Damson
Date
Dragon fruit
Dried apricot
Dried cranberry
Dried date
Dried fig
Dried mango
Dried pineapple
Dried prune
Dried apple
Elderberry
Fig
Gooseberry
Grape
Grapefruit
Guava
Honeydew melon
Jackfruit
Kiwi fruit
Kumquat
Lemon
Lime
Loganberry
Lychee
Mandarin
Mango
Melon
Mirabelle
Mulberry
Nectarine
Orange
Papaya
Passion fruit
Peach
Pear
Persimmon
Physalis
Pineapple
Plantain
Plum
Pomegranate
Pomelo
Quince
Raspberry
Redcurrant
Rhubarb
Satsuma
Starfruit
Strawberry
Tangerine
Watermelon
Whitecurrant
Yellow melon
`, { unit: 'piece', subcategory: 'fruit' });

// Fruit varieties are genuinely distinct products sold separately.
const appleVarieties = [
  'Braeburn apple', 'Fuji apple', 'Gala apple', 'Granny Smith apple', 'Golden Delicious apple',
  'Honeycrisp apple', 'Jazz apple', 'Jonagold apple', 'Pink Lady apple', 'Royal Gala apple',
  'Ambrosia apple', 'Bramley apple', 'Cox apple', 'Discovery apple', 'Egremont Russet apple',
  'Empire apple', 'McIntosh apple', 'Northern Spy apple', 'Opal apple', 'Pacific Rose apple',
  'Red Delicious apple', 'Spartan apple', 'Worcester Pearmain apple',
];
const pearVarieties = [
  'Anjou pear', 'Bartlett pear', 'Bosc pear', 'Comice pear', 'Concorde pear', 'Conference pear',
  'Forelle pear', 'Kaiser pear', 'Packham pear', 'Red Anjou pear', 'Seckel pear', 'Williams pear',
];
const tomatoVarieties = [
  'Beef tomato', 'Cherry tomato', 'Cherry vine tomato', 'Plum tomato', 'Roma tomato',
  'San Marzano tomato', 'Green tomato', 'Heirloom tomato', 'Kumato tomato', 'Oxheart tomato',
  'Round tomato', 'Vine tomato', 'Yellow tomato', 'Datterino tomato', 'Piccolo tomato',
  'Campari tomato', 'Sungold tomato', 'Costoluto tomato',
];
const potatoVarieties = [
  'Albert Bartlett potato', 'Charlotte potato', 'Desiree potato', 'Jersey Royal potato',
  'King Edward potato', 'Maris Piper potato', 'New potato', 'Red potato', 'Russet potato',
  'Sweet potato', 'White potato', 'Yukon Gold potato', 'Purple potato', 'Fingerling potato',
  'Waxy potato', 'Floury potato', 'Baby potato', 'Salad potato',
];
const pepperVarieties = [
  'Red bell pepper', 'Yellow bell pepper', 'Green bell pepper', 'Orange bell pepper',
  'Purple bell pepper', 'White bell pepper', 'Pointed red pepper', 'Padron pepper',
  'Poblano pepper', 'Jalapeno pepper', 'Serrano pepper', 'Habanero pepper', 'Scotch bonnet pepper',
  'Bird eye chilli', 'Cayenne chilli', 'Anaheim pepper', 'Banana pepper', 'Shishito pepper',
  'Piquillo pepper', 'Ramiro pepper', 'Long sweet pepper',
];
const mushroomVarieties = [
  'Button mushroom', 'Chestnut mushroom', 'Portobello mushroom', 'Flat mushroom',
  'Oyster mushroom', 'Shiitake mushroom', 'Enoki mushroom', 'King oyster mushroom',
  'Maitake mushroom', 'Chanterelle mushroom', 'Porcini mushroom', 'Morel mushroom',
  'Truffle', 'Black truffle', 'White truffle', 'Wood ear mushroom', 'Lion mane mushroom',
  'Turkey tail mushroom', 'Mushroom medley', 'Wild mushroom mix', 'Straw mushroom',
  'Nameko mushroom', 'Beech mushroom', 'Pioppino mushroom', 'Matsutake mushroom',
];
const onionVarieties = [
  'Red onion', 'White onion', 'Yellow onion', 'Brown onion', 'Sweet onion', 'Pearl onion',
  'Cocktail onion', 'Pickling onion', 'Torpedo onion', 'Vidalia onion', 'Cipollini onion',
  'Spring onion', 'Banana shallot', 'Echalion shallot', 'Round shallot', 'Leek', 'Baby leek',
];
const leafyVarieties = [
  'Cos lettuce', 'Iceberg lettuce', 'Little gem lettuce', 'Romaine lettuce', 'Butterhead lettuce',
  'Lollo rosso lettuce', 'Oak leaf lettuce', 'Batavia lettuce', 'Frisée', 'Chicory',
  'Radicchio', 'Endive', 'Watercress', 'Land cress', 'Rocket', 'Baby spinach', 'Mature spinach',
  'Swiss chard', 'Rainbow chard', 'Red chard', 'Kale', 'Curly kale', 'Cavolo nero', 'Red kale',
  'Spring greens', 'Collard greens', 'Mustard greens', 'Turnip greens', 'Beetroot greens',
  'Pak choi', 'Choy sum', 'Tatsoi', 'Mizuna', 'Komatsuna', 'Amaranth leaves',
  'Callaloo', 'Bok choy sum', 'Chinese broccoli', 'Water spinach', 'Purslane', 'Sorrel',
  'Dandelion greens', 'Nettles', 'Samphire', 'Sea kale', 'Witlof', 'Corn salad',
];
addList('produce', `
Butternut squash
Acorn squash
Spaghetti squash
Crown Prince squash
Kabocha squash
Patty pan squash
Yellow squash
Chayote
Pumpkin
Mini pumpkin
Cucumber
Mini cucumber
English cucumber
Kirby cucumber
Persian cucumber
Gherkin
Pickling cucumber
Celery
Celeriac
Carrot
Baby carrot
Chantenay carrot
Nantes carrot
Parsnip
Swede
Turnip
Beetroot
Golden beetroot
Candy beetroot
Radish
Daikon
Watermelon radish
Black radish
French breakfast radish
Kohlrabi
Purple kohlrabi
Fennel bulb
Florence fennel
Broccoli
Tenderstem broccoli
Purple sprouting broccoli
Broccolini
Cauliflower
Purple cauliflower
Romanesco
Green cabbage
Red cabbage
Savoy cabbage
White cabbage
Pointed cabbage
Napa cabbage
Brussels sprout
Baby Brussels sprout
Artichoke
Globe artichoke
Jerusalem artichoke
Asparagus
Purple asparagus
White asparagus
Aubergine
Baby aubergine
Thai aubergine
Courgette
Yellow courgette
Round courgette
Okra
Corn on the cob
Baby corn
Sweetcorn cob
Peas
Mangetout
Sugar snap pea
Garden pea
Broad bean
Edamame
Green bean
Runner bean
Wax bean
French bean
Yardlong bean
Bean sprouts
Alfalfa sprouts
Broccoli sprouts
Micro cress
Pea shoots
Sunflower shoots
Watercress sprouts
Mung bean sprouts
Lentil sprouts
Fenugreek sprouts
Radish sprouts
Garlic
Smoked garlic
Wild garlic
Black garlic
Ginger
Galangal
Turmeric root
Horseradish
Wasabi root
Lemongrass
Bamboo shoot
Water chestnut
Lotus root
Jicama
Cassava
Yuca
Taro
Eddoe
Yam
Sweet potato
Purple sweet potato
Breadfruit
Bitter melon
Bottle gourd
Dudhi
Ridge gourd
Snake gourd
Pointed gourd
Ivy gourd
Drumstick vegetable
Raw banana
Green papaya
Unripe mango
Tamarind
Kaffir lime leaf lime
Lime leaf
Pandan leaf
Banana blossom
Moringa pods
`, { unit: 'piece', subcategory: 'vegetables' });

// Fresh herbs and aromatics.
const freshHerbs = [
  'Basil', 'Thai basil', 'Holy basil', 'Parsley', 'Flat leaf parsley', 'Curly parsley',
  'Coriander', 'Dill', 'Mint', 'Spearmint', 'Peppermint', 'Tarragon', 'Chives', 'Garlic chives',
  'Rosemary', 'Thyme', 'Lemon thyme', 'Oregano', 'Marjoram', 'Sage', 'Chervil', 'Tarragon',
  'Bay leaf', 'Fresh bay leaf', 'Kaffir lime leaf', 'Curry leaf', 'Savory', 'Winter savory',
  'Summer savory', 'Lovage', 'Shiso', 'Perilla', 'Pandan', 'Lemongrass stalk', 'Epazote',
  'Hoja santa', 'Culantro', 'Papalo', 'Rau ram', 'Thai mint', 'Vietnamese mint', 'Fish mint',
];
for (const herb of freshHerbs) {
  add('produce', herb, { unit: 'bunch', subcategory: 'fresh herbs', aliases: [] });
}

for (const name of [
  ...appleVarieties, ...pearVarieties, ...tomatoVarieties, ...potatoVarieties,
  ...pepperVarieties, ...onionVarieties, ...leafyVarieties, ...mushroomVarieties,
]) add('produce', name, { unit: name.includes('mushroom') ? 'g' : 'piece', subcategory: 'vegetables' });

addList('produce', `
Alfalfa
Arame seaweed
Kombu seaweed
Nori seaweed
Wakame seaweed
Dulse seaweed
Hijiki seaweed
Sea spaghetti
Spirulina
Chlorella
`, { unit: 'g', subcategory: 'sea vegetables' });

// ---------------------------------------------------------------------------------------------
// Meat, poultry and game
// ---------------------------------------------------------------------------------------------

const animalCuts: Array<[string, string[]]> = [
  ['Chicken', ['breast', 'thigh', 'drumstick', 'wing', 'whole', 'mince', 'liver', 'heart', 'gizzard', 'tenderloin', 'kebab', 'sausage', 'drumette', 'crown', 'spatchcock']],
  ['Beef', ['mince', 'steak', 'sirloin steak', 'ribeye steak', 'rump steak', 'fillet steak', 'brisket', 'ribs', 'roasting joint', 'shin', 'chuck', 'brisket', 'burgers', 'brisket']],
  ['Pork', ['chop', 'loin', 'belly', 'shoulder', 'leg', 'trotter', 'mince', 'rack', 'tenderloin', 'cheek', 'liver', 'sausage', 'steak']],
  ['Lamb', ['chop', 'leg', 'shoulder', 'rack', 'mince', 'shank', 'loin', 'breast', 'liver', 'kidney', 'neck fillet', 'cutlets']],
  ['Turkey', ['breast', 'thigh', 'mince', 'whole', 'drumstick', 'wing', 'sausage', 'steak', 'crown']],
  ['Duck', ['breast', 'leg', 'whole', 'mince', 'wing', 'giblets', 'liver']],
  ['Goose', ['whole', 'breast', 'leg']],
  ['Venison', ['steak', 'sausage', 'mince', 'roast', 'liver']],
  ['Pheasant', ['whole', 'breast']],
  ['Partridge', ['whole', 'breast']],
  ['Rabbit', ['whole', 'leg', 'saddle']],
  ['Quail', ['whole', 'breast']],
  ['Guinea fowl', ['whole', 'breast']],
  ['Grouse', ['whole']],
  ['Wood pigeon', ['breast']],
  ['Wild boar', ['sausage', 'steak', 'mince']],
  ['Reindeer', ['steak', 'mince']],
  ['Bison', ['steak', 'mince']],
  ['Goat', ['shoulder', 'leg', 'mince']],
];
for (const [animal, cuts] of animalCuts) {
  const seen = new Set<string>();
  for (const cut of cuts) {
    const key = `${animal} ${cut}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    add('meat_poultry', `${animal} ${cut}`, { unit: 'g', subcategory: 'meat and poultry' });
  }
}

addList('meat_poultry', `
Bacon
Back bacon
Streaky bacon
Smoked bacon
Unsmoked bacon
Pancetta
Guanciale
Lardon
Prosciutto
Serrano ham
Jamon Iberico
Parma ham
Cooked ham
Honey roast ham
Gammon steak
Smoked gammon
Pork sausage
Cumberland sausage
Lincolnshire sausage
Bratwurst
Frankfurter
Chorizo
Linguica
Salami
Pepperoni
Mortadella
Bresaola
Cured sausage
Beef sausage
Pork and apple sausage
Lamb kofta
Beef kofta
Chicken kofta
Meatball
Meatloaf mix
Ox liver
Ox tail
Ox cheek
Beef tripe
Lamb sweetbread
Veal escalope
Veal chop
Veal mince
Duck confit
Parma-style ham
Kielbasa
Andouille sausage
Boudin noir
Black pudding
White pudding
Haggis
Corned beef
Pastrami
Sliced turkey
Sliced chicken
Chicken schnitzel
Pork schnitzel
Chicken liver parfait mix
Pig cheek
Pig trotter
Pork rind
Bone marrow
Beef dripping
Lard
Chicken skin
Duck fat
`, { unit: 'g', subcategory: 'meat and poultry' });

// ---------------------------------------------------------------------------------------------
// Seafood
// ---------------------------------------------------------------------------------------------

const fishSpecies = lines(`
Anchovy
Basa
Bream
Brill
Catfish
Clam
Cod
Coley
Conger eel
Dab
Dogfish
Eel
Flounder
Gurnard
Haddock
Hake
Halibut
Herring
John Dory
Kingfish
Ling
Mackerel
Marlin
Monkfish
Mullet
Grey mullet
Red mullet
Perch
Pike
Pilchard
Plaice
Pollock
Pomfret
Red snapper
Saithe
Salmon
Sardine
Sea bass
Sea bream
Shark
Skate
Smelt
Sole
Dover sole
Lemon sole
Sprat
Swordfish
Tilapia
Trout
Rainbow trout
Tuna
Turbot
Whitebait
Whiting
Wolffish
Zander
Carp
Roach
Rudd
Sprat
Pouting
`, );

for (const fish of fishSpecies) {
  add('seafood', fish, { unit: 'g', subcategory: 'fish', popularity: 45 });
}

// Cuts and common preparations of the most-purchased fish.
for (const fish of [
  'Cod', 'Haddock', 'Salmon', 'Trout', 'Mackerel', 'Sea bass', 'Sea bream', 'Tilapia',
  'Tuna', 'Pollock', 'Hake', 'Plaice', 'Lemon sole', 'Dover sole', 'Halibut', 'Swordfish',
  'Monkfish', 'Bream', 'Snapper', 'Catfish',
]) {
  add('seafood', `${fish} fillet`, { unit: 'g', subcategory: 'fish' });
}
for (const fish of ['Cod', 'Haddock', 'Salmon', 'Mackerel', 'Herring', 'Trout', 'Sardine', 'Pilchard', 'Sprat', 'Eel', 'Tuna', 'Anchovy']) {
  add('seafood', `Smoked ${fish.toLowerCase()}`, { unit: 'g', subcategory: 'smoked fish' });
}
for (const fish of ['Tuna', 'Sardine', 'Anchovy', 'Mackerel', 'Pilchard', 'Herring', 'Salmon']) {
  add('seafood', `Canned ${fish.toLowerCase()}`, { unit: 'can', subcategory: 'canned fish', popularity: 55 });
}

addList('seafood', `
Prawn
King prawn
Tiger prawn
Colossal prawn
Atlantic shrimp
Brown shrimp
Cold water prawn
Crevette
Langoustine
Scampi
Crayfish
Lobster
Spiny lobster
Crab
Brown crab
Snow crab
King crab
Dungeness crab
Soft shell crab
Crab claw
Mussel
Green mussel
Black mussel
Manila clam
Clam
Razor clam
Cockle
Whelk
Oyster
Pacific oyster
Native oyster
Scallop
Queen scallop
Diver scallop
Squid
Calamari
Cuttlefish
Octopus
Baby octopus
Whelk
Periwinkle
Sea snail
Sea urchin
Sea cucumber
Jellyfish
Abalone
Conch
Geoduck
Surimi
Crab stick
Taramasalata base
Bottarga
Salted cod
Baccala
Kipper
Bloater
Rollmop
Gravadlax
Lox
Whitebait
`, { unit: 'g', subcategory: 'shellfish', popularity: 45 });

// ---------------------------------------------------------------------------------------------
// Dairy and eggs
// ---------------------------------------------------------------------------------------------

addList('dairy_eggs', `
Milk
Egg
Butter
Cheese
Yoghurt
Whole milk
Semi-skimmed milk
Skimmed milk
Channel Island milk
Jersey milk
Guernsey milk
Filtered milk
UHT milk
Powdered milk
Evaporated milk
Condensed milk
Goat milk
Sheep milk
Buffalo milk
A2 milk
Lactose-free milk
Buttermilk
Soured milk
Acidophilus milk
Single cream
Double cream
Whipping cream
Clotted cream
Creme fraiche
Creme legere
Sour cream
Half and half
Elmlea-style cream alternative
Greek yoghurt
Greek style yoghurt
Natural yoghurt
Whole milk yoghurt
Low fat yoghurt
Skyr
Icelandic yoghurt
Kefir
Drinking yoghurt
Goat yoghurt
Sheep yoghurt
Coconut yoghurt
Soya yoghurt
Oat yoghurt
Almond yoghurt
Cottage cheese
Low fat cottage cheese
Cream cheese
Full fat cream cheese
Light cream cheese
Whipped cream cheese
Mascarpone
Ricotta
Curd cheese
Quark
Fromage frais
Petit suisse
Labneh
Paneer
Halloumi
Feta
Cypriot halloumi
Sheep feta
Goat cheese
Goat cheese log
Roule goat cheese
Unsalted butter
Salted butter
Slightly salted butter
European style butter
Cultured butter
Clarified butter
Ghee
Goat butter
Sheep butter
Margarine
Vegetable spread
Olive oil spread
Sunflower spread
`, { unit: 'g', subcategory: 'milk and cream', popularity: 60 });

// A broad cheese list; each cheese is a distinct product.
const cheeses = lines(`
Cheddar
Mature cheddar
Extra mature cheddar
Vintage cheddar
Farmhouse cheddar
West Country cheddar
Red Leicester
Double Gloucester
Single Gloucester
Cheshire
Cheshire Vale
Lancashire
Tasty Lancashire
Creamy Lancashire
Wensleydale
Cranberry Wensleydale
Apricot Wensleydale
Swaledale
Derby
Sage Derby
Caerphilly
Dunlop
Applewood smoked cheddar
Smoked cheddar
Smoked Applewood
Stilton
Blue Stilton
White Stilton
Shropshire blue
Buxton blue
Dorset blue
Cornish blue
Cropwell Bishop Stilton
Colston Bassett Stilton
Stinking Bishop
Brie
Camembert
Coulommiers
Brillat-Savarin
Chaource
Chabichou du Poitou
Sainte-Maure de Touraine
Valencay
Bleu d'Auvergne
Roquefort
Fourme d'Ambert
Bleu des Causses
Comte
Beaufort
Gruyere
Emmental
Appenzeller
Raclette
Reblochon
Munster
Epoisses
Langres
Livarot
Pont l'Eveque
Neufchatel
Camembert de Normandie
Brie de Meaux
Brie de Melun
Chaussée aux Moines
Saint Marcellin
Banon
Ossau-Iraty
Abondance
Cantal
Laguiole
Salers
Tome des Bauges
Persillé de Beaufort
Boursin
Chaumes
Port Salut
Saint Paulin
Rondelé
Caprice des Dieux
Crottin de Chavignol
Brillat Savarin
Chablis cheese
Dijon cheese
Morbier
Rigotte de Condrieu
Selles-sur-Cher
Pouligny-Saint-Pierre
Valençay
Chavroux
Montrachet
Sainte Maure
Crottin
Parmesan
Parmigiano Reggiano
Grana Padano
Pecorino Romano
Pecorino Toscano
Pecorino Sardo
Asiago
Montasio
Gorgonzola
Gorgonzola Dolce
Gorgonzola Piccante
Taleggio
Fontina
Toma
Robiola
Provolone
Provolone Piccante
Mozzarella
Buffalo mozzarella
Cherry mozzarella
Burrata
Stracciatella
Ricotta salata
Ricotta affumicata
Mascarpone
Bel Paese
Caciocavallo
Scamorza
Smoked scamorza
Toma Piemontese
Castelmagno
Raschera
Bitto
Valtellina Casera
Bagoss
Crescenza
Squacquerone
Fior di latte
Canestrato
Ragusano
Caciocavallo silano
Manchego
Idiazabal
Roncal
Mahón
Tetilla
San Simon
Cabrales
Picón Bejes-Tresviso
Gamoneu
Torta del Casar
Queso de Murcia
Queso Manchego curado
Mallorcan Mahon
Valdeon
Afuega'l Pitu
Arzua-Ulloa
Tetilla
Cebreiro
Edam
Gouda
Aged Gouda
Smoked Gouda
Baby Gouda
Maasdam
Leerdammer
Beemster
Old Amsterdam
Boerenkaas
Leyden
Friesekaas
Kernhem
Rookkaas
Comte Extra
Gruyere d'Alpage
Emmentaler
Tete de Moine
Vacherin Fribourgeois
Vacherin Mont d'Or
Sbrinz
Formaggio d'Alpe Ticinese
Hoch Ybrig
Appenzeller Extra
Raclette du Valais
Etivaz
Muttenz
Schabziger
Bryndza
Ostiepok
Korbacik
Parenica
Feta
Kasseri
Kefalograviera
Graviera
Myzithra
Anthotyro
Metsovone
Manouri
Xynomyzithra
Formaella
Batzos
Anevato
Halloumi
Grill halloumi
Anari
Kefalotyri
Tulum
Beyaz peynir
Ezine peynir
Kashar
Otlu peynir
Lor peynir
Kashkaval
Brinza
Sirene
White brined cheese
Akkawi
Nabulsi
Jibneh Arabieh
Majdouleh
Shanklish
Labneh balls
Quraish
Mish
Baramily
Kareish
Roumy
Istanbuli
Tilsit
Butterkäse
Trappistenkäse
Limburger
Mainzer
Harzer
Handkäse
Nieheimer
Weisslacker
Romadur
Camembert German style
Allgäuer Bergkäse
Allgäuer Emmentaler
Altenburger Ziegenkäse
Hirtenkäse
Osterkron
Tête de Moine
Danablu
Danish Blue
Esrom
Danbo
Havarti
Havarti with dill
Tilsit Danish
Saga blue
Rosenborg blue
Gamle Ole
Ridder
Gouda with cumin
Edam with herbs
Fynbo
Samsø
Vesterhavsost
Maribo
Molbo
Tybo
Elbo
Knight cheese
Riberhus
Mandalay
Havarti with jalapeno
Brie with herbs
Camembert with Calvados
Munster au cumin
Banon
Pélardon
Mimolette
Mimolette vieille
Edam smoked
Leyden with cumin
Boeren-Leidse met sleutels
Comte with black truffle
Parmigiano Reggiano Vacche Rosse
Grana Padano Riserva
Pecorino Toscano DOP
Pecorino Romano DOP
Caciocavallo Podolico
Provolone Valpadana
Gorgonzola DOP
Taleggio DOP
Fontina Valle d'Aosta
Toma di Lanzo
Robiola di Roccaverano
Castelmagno DOP
Raschera DOP
Bitto DOP
Vastedda della valle del Belice
Ragusano DOP
Piacentinu Ennese
Maiorchino
Canestrato Pugliese
Pecorino di Filiano
Monterey Jack
Pepper Jack
Colby
Colby Jack
American cheese
Cream cheese brick
Neufchatel American
Brick cheese
Muenster
Liederkranz
Bierkase
Smear-ripened cow cheese
Queso fresco
Queso blanco
Queso Oaxaca
Queso Chihuahua
Queso de Prensa
Queso Panela
Queso Cotija
Queso Anejo
Crema Mexicana
Quesa Dilla
Oaxaca string cheese
QuesoAsadero
Chihuahua cheese
Manchego Mexican
Cotija
Requeson
Queso de Bola
Queso de Cabra
Queso Iberico
Queso de Cabrales
Tetilla
Arzúa-Ulloa
Cebreiro
San Simón da Costa
Queso de Valdeón
Picón Bejes-Tresviso
Afuega'l Pitu
Gamoneu
Beyaz Peynir
Otlu Peynir
Civil Peynir
Tulum Peyniri
Kopya
Cottage cheese with chives
Cottage cheese with pineapple
Quark with herbs
Cream cheese with chives
Cream cheese with garlic and herbs
Wensleydale with cranberries
Red Leicester with chilli
Double Gloucester with chives
Cheddar with caramelised onion
Cheddar with chilli
Cheddar with port
Cheddar with ale
Wensleydale with ginger
Blue cheese with apricot
Brie with cranberry
Camembert with garlic
Goat cheese with honey
Feta with herbs
Halloumi with chilli
Halloumi with mint
Paneer with spices
`);

for (const cheese of cheeses) {
  add('dairy_eggs', cheese, { unit: 'g', subcategory: 'cheese', popularity: /cheddar|mozzarella|parmesan|feta|brie|halloumi|cream cheese/i.test(cheese) ? 55 : 25 });
}

addList('dairy_eggs', `
Free range egg
Organic egg
Large egg
Medium egg
Small egg
Duck egg
Quail egg
Goose egg
Turkey egg
Ostrich egg
Pheasant egg
Egg white
Egg yolk
Liquid egg
Pasteurised egg
Egg substitute
`, { unit: 'piece', subcategory: 'eggs', popularity: 65 });

// ---------------------------------------------------------------------------------------------
// Bread and bakery
// ---------------------------------------------------------------------------------------------

addList('bakery', `
Bread
White bread
Wholemeal bread
Granary bread
Seeded bread
Sourdough bread
Rye bread
Pumpernickel
Ciabatta
Focaccia
Baguette
Bloomberg loaf
Bridge roll
Soda bread
Brioche
Challah
Milk roll
White sliced loaf
Wholemeal sliced loaf
Toastie loaf
Farmhouse loaf
Tiger bread
Cob loaf
Cottage loaf
Tin loaf
Batch loaf
Plait loaf
Cheese bread
Olive bread
Sun-dried tomato bread
Onion bread
Walnut bread
Cranberry bread
Sourdough boules
Stottie cake
Barm cake
Teacake
Bread roll
Dinner roll
Brioche bun
Burger bun
Hot dog bun
Pretzel bun
Pitta bread
Wholemeal pitta
Kebab naan
Naan bread
Garlic naan
Peshwari naan
Kulcha
Roti
Chapati
Paratha
Lacha paratha
Tandoori roti
Puri
Bhatura
Kerala parotta
Matzo
Matzah
Crispbread
Rye crispbread
Tortilla wrap
Corn tortilla
Flour tortilla
Wholewheat tortilla
Spinach tortilla
Tomato tortilla
Taco shell
Tostada
Arepa
Pupusa
Gordita
Sope
Focaccia sandwich
Panini
Baguette roll
Bakery roll
Pretzel
Salted pretzel
Soft pretzel
Breadstick
Grissini
Crostini
Bruschetta bread
Crouton
Panko breadcrumb
Breadcrumb
Tear and share bread
Cheese twist
Sausage roll
Pork pie
Steak slice
Cornish pasty
Meat pie
Chicken pie
Shepherds pie pastry
Vol au vent
Puff pastry
Filo pastry
Brick pastry
Spring roll wrapper
Wonton wrapper
Dumpling wrapper
Gyoza wrapper
Samosa pastry
Pizza base
Pizza dough
Pizza dough ball
Garlic bread
Cheese and garlic bread
Focaccia bread mix
Cinnamon roll
Danish pastry
Croissant
Pain au chocolat
Pain aux raisins
Almond croissant
Maple pecan plaited pastry
Chelsea bun
Hot cross bun
Bath bun
Belgian bun
Iced bun
Fruit bun
Currant bun
Spiced bun
Doughnut
Jam doughnut
Ring doughnut
Custard doughnut
Yum yum
Apple turnover
Cherry turnover
Apple strudel
Baklava
Eccles cake
Banbury cake
Chorley cake
Scone
Cheese scone
Fruit scone
Drop scone
Pancake stack
Crumpet
Pikelet
Waffle
Belgian waffle
Muffin
English muffin
Teacake muffin
Bagel
Plain bagel
Sesame bagel
Poppy seed bagel
Everything bagel
Cinnamon raisin bagel
Onion bagel
Rye bagel
Bialy
Donut
Beignet
Churro
Crepe
Galette
Blini
Blinis
Bread pudding
Summer pudding
Trifle sponge
Sponge cake
Victoria sponge
Madeira cake
Lemon drizzle cake
Carrot cake
Coffee and walnut cake
Chocolate cake
Red velvet cake
Cheesecake base
Tart case
Shortcrust pastry
Sweet shortcrust pastry
Hot water crust pastry
Choux pastry
Puff pastry block
All butter puff pastry
Ready rolled puff pastry
`);

// ---------------------------------------------------------------------------------------------
// Rice, grains, pasta and noodles
// ---------------------------------------------------------------------------------------------

addList('grains_pasta', `
Pasta
Rice
Basmati rice
Brown basmati rice
White basmati rice
Jasmine rice
Thai fragrant rice
Long grain rice
Long grain brown rice
Short grain rice
Medium grain rice
Pudding rice
Arborio rice
Carnaroli rice
Vialone Nano rice
Risotto rice
Sushi rice
Sticky rice
Glutinous rice
Wild rice
Red rice
Black rice
Forbidden rice
Brown rice
Wholegrain rice
Easy cook rice
Instant rice
Microwave rice
Uncle Ben's style rice
Paella rice
Bomba rice
Calasparra rice
Carnaroli
Red cargo rice
Cracked rice
Rice flakes
Puffed rice
Rice flour
Brown rice flour
Glutinous rice flour
Sweet rice flour
Rice noodles
Flat rice noodles
Thin rice noodles
Wide rice noodles
Vermicelli rice noodles
Glass noodles
Cellophane noodles
Mung bean noodles
Sweet potato noodles
Buckwheat noodles
Soba noodles
Udon noodles
Somen noodles
Ramen noodles
Egg noodles
Wheat noodles
Hokkien noodles
Chow mein noodles
Lo mein noodles
Crispy noodles
Instant noodles
Konjac noodles
Shirataki noodles
Zucchini noodles
Spiral pasta
Spaghetti
Spaghettini
Linguine
Fettuccine
Tagliatelle
Pappardelle
Bucatini
Capellini
Angel hair pasta
Vermicelli pasta
Orzo
Risoni
Fusilli
Rotini
Farfalle
Bow tie pasta
Penne
Rigatoni
Ziti
Mostaccioli
Macaroni
Elbow macaroni
Ditalini
Tubetti
Cannelloni
Manicotti
Conchiglie
Shell pasta
Lumache
Orecchiette
Strozzapreti
Cavatappi
CorkScrew pasta
Gemelli
Casarecce
Campanelle
Radiatori
Fusilli lunghi
Trofie
Trenette
Bavette
Lasagne sheets
Egg lasagne
Wholewheat pasta
Gluten free pasta
Brown rice pasta
Corn pasta
Chickpea pasta
Red lentil pasta
Edamame pasta
Spinach pasta
Tomato pasta
Gnocchi
Gnocchetti
Cavatelli
Cannelloni shells
Paccheri
Mafaldine
Fazzoletti
Anelli
Stelline
Pastina
Acini di pepe
Fideo
Kritharaki
Trahana
Couscous
Wholewheat couscous
Israeli couscous
Pearl couscous
Bulgur wheat
Fine bulgur
Coarse bulgur
Freekeh
Quinoa
White quinoa
Red quinoa
Black quinoa
Tricolour quinoa
Millet
Hulled millet
Sorghum
Teff grain
Amaranth grain
Buckwheat groats
Kasha
Barley
Pearl barley
Pot barley
Barley flakes
Spelt grain
Farro
Einkorn
Emmer
Kamut
Wheat berries
Rye grain
Oat groats
Steel cut oats
Rolled oats
Jumbo oats
Instant oats
Oat bran
Wheat bran
Wheatgerm
Semolina
Fine semolina
Coarse semolina
Polenta
Fine polenta
Instant polenta
Cornmeal
Masa harina
Masa lista
Hominy
Grits
Cornflour
Potato starch
Tapioca starch
Arrowroot
Cassava flour
Plantain flour
Gram flour
Chickpea flour
Besan
Rice paper
Spring roll pastry
Wonton pastry
Samosa sheets
Lasagne pasta sheets
Pasta shells
Alphabet pasta
Soup pasta
`, { unit: 'g', subcategory: 'rice pasta and grains', popularity: 45 });

// ---------------------------------------------------------------------------------------------
// Beans, legumes and pulses
// ---------------------------------------------------------------------------------------------

addList('beans_legumes', `
Chickpea
Dried chickpea
Canned chickpea
Black chickpea
Kala chana
Green chickpea
Red lentil
Split red lentil
Orange lentil
Brown lentil
Green lentil
Puy lentil
Beluga lentil
Yellow lentil
Split pea
Green split pea
Yellow split pea
Black eyed pea
Cowpea
Black bean
Kidney bean
Red kidney bean
White kidney bean
Cannellini bean
Haricot bean
Navy bean
Pinto bean
Borlotti bean
Cranberry bean
Adzuki bean
Mung bean
Moong dal
Urad dal
Toor dal
Chana dal
Masoor dal
Rajma
Black turtle bean
Fava bean
Broad bean
Lima bean
Butter bean
Baby lima bean
Soya bean
Edamame bean
Lupin bean
Peanut
Red bean
Kidney bean dried
Canned black beans
Canned kidney beans
Canned cannellini beans
Canned butter beans
Canned borlotti beans
Canned chickpeas in water
Canned lentils
Baked beans
Heinz-style baked beans
Baked beans in tomato sauce
Baked beans with sausages
Refried beans
Refried black beans
Refried pinto beans
Mushy peas
Canned peas
Canned sweetcorn
Canned green beans
Canned broad beans
Tofu
Silken tofu
Firm tofu
Extra firm tofu
Smoked tofu
Fried tofu puffs
Tempeh
Tempeh burger
Natto
Miso
White miso
Red miso
Yellow miso
Barley miso
Soy sauce
Tamari
Shoyu
Ponzu
Black bean paste
Fermented black beans
Doubanjiang
Gochujang
Doenjang
Chunjang
Sambal oelek
Sambal paste
Kecap manis
Hoisin sauce
Oyster sauce
Fish sauce
Shrimp paste
Belacan
Bagoong
`, { unit: 'can', subcategory: 'beans and pulses', popularity: 45 });

// ---------------------------------------------------------------------------------------------
// Herbs, spices and seasonings
// ---------------------------------------------------------------------------------------------

const wholeSpiceForms: Array<[string, string]> = [
  ['Allspice', 'Allspice berries'],
  ['Anise', 'Star anise'],
  ['Caraway', 'Caraway seeds'],
  ['Cardamom', 'Cardamom pods'],
  ['Celery seed', 'Celery seeds'],
  ['Clove', 'Whole cloves'],
  ['Coriander seed', 'Coriander seeds'],
  ['Cumin seed', 'Cumin seeds'],
  ['Dill seed', 'Dill seeds'],
  ['Fennel seed', 'Fennel seeds'],
  ['Fenugreek seed', 'Fenugreek seeds'],
  ['Mustard seed', 'Mustard seeds'],
  ['Nigella seed', 'Nigella seeds'],
  ['Nutmeg', 'Whole nutmeg'],
  ['Peppercorn', 'Black peppercorns'],
  ['Pink peppercorn', 'Pink peppercorns'],
  ['Sichuan peppercorn', 'Sichuan peppercorns'],
  ['White peppercorn', 'White peppercorns'],
  ['Poppy seed', 'Poppy seeds'],
  ['Sesame seed', 'Sesame seeds'],
  ['Ajwain seed', 'Ajwain seeds'],
  ['Annatto seed', 'Annatto seeds'],
  ['Cacao nib', 'Cacao nibs'],
  ['Juniper berry', 'Juniper berries'],
  ['Mace', 'Mace blades'],
  ['Long pepper', 'Long pepper'],
  ['Grains of paradise', 'Grains of paradise'],
];
for (const [, whole] of wholeSpiceForms) {
  add('herbs_spices', whole, { unit: 'g', subcategory: 'whole spices' });
}

const groundSpices = lines(`
Allspice
Anise
Annatto
Asafoetida
Caraway
Cardamom
Cayenne
Celery
Chilli
Chipotle chilli
Cinnamon
Clove
Coriander
Cumin
Dill
Fennel
Fenugreek
Galangal
Garlic
Ginger
Horseradish
Mace
Mustard
Nutmeg
Onion
Paprika
Smoked paprika
Sweet paprika
Hot paprika
Piment d'Espelette
Black pepper
White pepper
Green pepper
Pink pepper
Sichuan pepper
Tasmanian pepper
Long pepper
Turmeric
Wasabi
Ajwain
Sumac
Amchoor
Peppercorn medley
Grains of paradise
`, );
for (const spice of groundSpices) {
  add('herbs_spices', `Ground ${spice.toLowerCase()}`, { unit: 'g', subcategory: 'ground spices' });
}

addList('herbs_spices', `
Garam masala
Paprika
Smoked paprika
Sweet paprika
Hot paprika
Kitchen king masala
Pav bhaji masala
Sambar powder
Ras el hanout
Chermoula spice
Berbere
Mitmita
Shiro powder
Suya spice
Yaji spice
Peri peri seasoning
Cajun seasoning
Creole seasoning
Old Bay style seasoning
Jerk seasoning
Adobo seasoning
Sazon seasoning
Taco seasoning
Fajita seasoning
Chimichurri seasoning
Herbes de Provence
Italian seasoning
Bouquet garni
Poultry seasoning
Stuffing mix seasoning
Pickling spice
Mulling spice
Pumpkin pie spice
Apple pie spice
Five spice powder
Chinese five spice
Seven spice
Baharat
Advieh
Chaat masala
Tea masala
Gomasio
Furikake
Shichimi togarashi
Nanami togarashi
Yuzu kosho
Mushroom seasoning powder
Chicken seasoning
Beef seasoning
Vegetable seasoning
Greek seasoning
Lemon pepper
Montreal steak seasoning
Barbecue rub
Coffee rub
Dry rub
Spice mix
Curry paste
Thai red curry paste
Thai green curry paste
Thai yellow curry paste
Massaman curry paste
Panang curry paste
Korma curry paste
Tikka masala paste
Madras curry paste
Rogan josh paste
Jalfrezi curry paste
Balti curry paste
Vindaloo curry paste
Laksa paste
Rendang paste
Tom yum paste
Tom kha paste
Green curry paste
Red curry paste
Garam masala paste
Ginger garlic paste
`, { unit: 'g', subcategory: 'spice blends and pastes' });

addList('herbs_spices', `
Salt
Sea salt
Fine sea salt
Coarse sea salt
Flaked sea salt
Maldon-style sea salt
Kosher salt
Table salt
Rock salt
Himalayan pink salt
Celtic sea salt
Fleur de sel
Smoked salt
Truffle salt
Garlic salt
Onion salt
Celery salt
Lemon salt
Chilli salt
Black salt
Kala namak
Seasoned salt
Dried oregano
Dried thyme
Dried rosemary
Dried basil
Dried parsley
Dried dill
Dried mint
Dried sage
Dried marjoram
Dried tarragon
Dried chervil
Dried chives
Dried bay leaves
Dried coriander leaf
Dried lemongrass
Dried kaffir lime leaf
Dried curry leaf
Dried fenugreek leaf
Kasuri methi
Dried mint flakes
Dried garlic flakes
Dried onion flakes
Nutritional yeast
Brewer's yeast
Marmite
Yeast extract
Vegemite
Bouillon powder
Chicken stock cube
Beef stock cube
Vegetable stock cube
Fish stock cube
Mushroom stock cube
Ham stock cube
Dashi stock powder
Dashi stock granules
Kombu dashi
Bonito flakes
Katsuobushi
Nori sheets
MSG
Monosodium glutamate
Liquid smoke
Vanilla salt
Truffle oil salt
`, { unit: 'g', subcategory: 'seasonings', popularity: 50 });

// ---------------------------------------------------------------------------------------------
// Oils, vinegars, sauces and condiments
// ---------------------------------------------------------------------------------------------

addList('oils_sauces', `
Extra virgin olive oil
Virgin olive oil
Olive oil
Light olive oil
Pomace olive oil
Sunflower oil
Vegetable oil
Rapeseed oil
Canola oil
Corn oil
Groundnut oil
Peanut oil
Sesame oil
Toasted sesame oil
Coconut oil
Avocado oil
Grapeseed oil
Safflower oil
Walnut oil
Almond oil
Hazelnut oil
Flaxseed oil
Hemp oil
Pumpkin seed oil
Rice bran oil
Mustard oil
Chilli oil
Garlic oil
Truffle oil
Basil infused oil
Rosemary infused oil
Oregano infused oil
White truffle oil
Black truffle oil
Spray olive oil
Spray sunflower oil
Cooking spray
Ghee
Butter oil
Clarified butter
Palm oil
Borage oil
Evening primrose oil
Argan oil
MCT oil
Cod liver oil
Olive oil spray
Sunflower oil spray
Coconut oil spray
White wine vinegar
Red wine vinegar
Sherry vinegar
Balsamic vinegar
Balsamic glaze
Apple cider vinegar
Cider vinegar
Malt vinegar
Distilled vinegar
White vinegar
Rice vinegar
Brown rice vinegar
Seasoned rice vinegar
Mirim rice vinegar
Black vinegar
Chinkiang vinegar
Date vinegar
Fig vinegar
Raspberry vinegar
Champagne vinegar
Tarragon vinegar
Garlic vinegar
Chilli vinegar
Brewed malt vinegar
Pickling vinegar
Wine vinegar
Sushi vinegar
Ketchup
Tomato ketchup
Tomato sauce
Passata
Chopped tomatoes
Diced tomatoes
Crushed tomatoes
Tomato puree
Tomato paste
Double concentrate tomato paste
Sun-dried tomato paste
Sun-dried tomatoes in oil
Semi-dried tomatoes
Brown sauce
Worcestershire sauce
Lea and Perrins style sauce
HP style brown sauce
Steak sauce
Barbecue sauce
Smoky barbecue sauce
Sweet baby ray style sauce
Hot sauce
Tabasco
Sriracha
Frank's style hot sauce
Peri peri sauce
Encona style hot pepper sauce
Scotch bonnet hot sauce
Cholula style hot sauce
Valentina style hot sauce
Chipotle hot sauce
Buffalo sauce
Nando's style medium sauce
Garlic sauce
Tartare sauce
Burger sauce
Salsa
Tomato salsa
Salsa verde
Pico de gallo
Nacho cheese sauce
Queso dip
Guacamole
Hummus
Tahini
Tahini sauce
Tzatziki
Raita
Mint raita
Cucumber raita
Yoghurt dip
French dressing
Italian dressing
Vinaigrette
Caesar dressing
Ranch dressing
Blue cheese dressing
Thousand island dressing
Greek dressing
Balsamic dressing
Honey mustard dressing
Coleslaw dressing
Mayonnaise
Real mayonnaise
Light mayonnaise
Vegan mayonnaise
Garlic mayonnaise
Aioli
Chipotle mayo
Truffle mayo
Wasabi mayo
Salad cream
Sandwich spread
Miracle whip style spread
Dijon mustard
Wholegrain mustard
English mustard
Yellow mustard
American mustard
French's style mustard
Honey mustard
Sweet mustard
Hot English mustard
German mustard
Bavarian sweet mustard
Polish mustard
Russian mustard
Chinese hot mustard
Japanese mustard
Moutarde de Meaux
Branston pickle
Branston style pickle
Sweet pickle
Piccalilli
Mango chutney
Lime pickle
Onion chutney
Tomato chutney
Apple chutney
Redcurrant jelly
Mint sauce
Cranberry sauce
Horseradish sauce
Tartare sauce
Mushy pea relish
Relish
Hot dog relish
Corn relish
Onion relish
Burger relish
Gherkin pickle
Pickled cucumber
Pickled onion
Pickled silverskin onions
Pickled red cabbage
Pickled beetroot
Pickled walnuts
Pickled gherkins
Pickled jalapenos
Pickled chillies
Pickled ginger
Pickled lemons
Preserved lemon
Olives
Green olives
Black olives
Kalamata olives
Manzanilla olives
Nocellara olives
Olive tapenade
Green olive tapenade
Black olive tapenade
Capers
Banana blossom pickle
Mango pickle
Lemon pickle
Fish paste
Shrimp sauce
Soy sauce
Dark soy sauce
Light soy sauce
Sweet soy sauce
Mushroom soy sauce
Tamari soy sauce
Coconut aminos
Hoisin sauce
Black bean sauce
Sesame paste
Peanut sauce
Satay sauce
Sweet chilli sauce
Thai sweet chilli dipping sauce
Fish sauce
Oyster sauce
Hoisin and garlic sauce
Black pepper sauce
Chow mein sauce
Stir fry sauce
Teriyaki sauce
Yakitori sauce
Tonkatsu sauce
Okonomiyaki sauce
Ponzu sauce
Mentsuyu sauce
Yuzu sauce
Pesto
Basil pesto
Red pesto
Artichoke pesto
Rocket pesto
Sun-dried tomato pesto
Truffle pesto
Green tapenade
Chimichurri
Sofrito
Mole sauce
Adobo sauce
Achiote paste
Mojo sauce
Mojo verde
Mojo rojo
Romesco sauce
Picada
Salsa macha
Tamarin sauce
Tamarind chutney
Sweet and sour sauce
Duck sauce
Plum sauce
Hoisin dipping sauce
Kung po sauce
Black bean garlic sauce
Garlic chilli sauce
Chiu chow chilli oil
Lao gan ma style chilli oil
Crispy chilli oil
Xo sauce
Sambal oelek
Sambal manis
Belacan
Ketjap manis
Ketjap asin
Satay peanut sauce
Nasi goreng paste
Bumbu seasoning
Coconut milk
Coconut cream
Coconut milk powder
Creamed coconut
Oat cream
Soya cream
Almond cooking cream
Cashew cream
`, { unit: 'bottle', subcategory: 'oils vinegars and sauces', popularity: 45 });

// ---------------------------------------------------------------------------------------------
// Baking ingredients
// ---------------------------------------------------------------------------------------------

addList('baking', `
Plain flour
Self raising flour
Bread flour
Strong white flour
Strong wholemeal flour
Wholemeal flour
Spelt flour
Rye flour
Barley flour
Rice flour
Gluten free flour
Gluten free plain flour
Gluten free self raising flour
Almond flour
Coconut flour
Chickpea flour
Buckwheat flour
Oat flour
Potato flour
Tapioca flour
Cornflour
Potato flour
Tapioca flour
Semolina flour
00 flour
Type 00 pizza flour
Type 405 flour
Type 550 flour
Type 1050 flour
Fine caster sugar
Caster sugar
Granulated sugar
White sugar
Brown sugar
Light brown sugar
Dark brown sugar
Muscovado sugar
Demerara sugar
Turbinado sugar
Cane sugar
Coconut sugar
Golden caster sugar
Icing sugar
Fondant icing sugar
Liquid glucose
Glucose syrup
Golden syrup
Treacle
Black treacle
Maple syrup
Agave syrup
Rice syrup
Corn syrup
Date syrup
Malt extract
Barley malt syrup
Honey
Honeycomb
Baking powder
Bicarbonate of soda
Cream of tartar
Bakers yeast
Active dried yeast
Instant yeast
Fresh yeast
Quick yeast
Bread improver
Xanthan gum
Guar gum
Psyllium husk
Agar agar
Gelatine
Leaf gelatine
Powdered gelatine
Pectin
Jam sugar
Preserving sugar
Vanilla extract
Vanilla bean paste
Vanilla pods
Vanilla essence
Almond extract
Peppermint extract
Lemon extract
Orange extract
Rum extract
Coffee extract
Butterscotch flavouring
Strawberry flavouring
Rose water
Orange blossom water
Food colouring
Red food colouring
Blue food colouring
Green food colouring
Yellow food colouring
Black food colouring
Gel food colouring
Cocoa powder
Dutched cocoa
Cacao powder
Dark chocolate
Milk chocolate
White chocolate
Ruby chocolate
Cooking chocolate
Chocolate chips
Dark chocolate chips
Milk chocolate chips
White chocolate chips
Chocolate chunks
Chocolate sprinkles
Hundreds and thousands
Sugar sprinkles
Edible glitter
Royal icing
Ready roll icing
Marzipan
Fondant
Sugar paste
Cake decorations
Baking cases
Cupcake cases
Muffin cases
Loaf tin liner
Parchment paper
Baking parchment
Silicone baking mat
Cake release spray
Sprinkles
`, { unit: 'g', subcategory: 'baking', popularity: 40 });

// ---------------------------------------------------------------------------------------------
// Nuts and seeds
// ---------------------------------------------------------------------------------------------

addList('nuts_seeds', `
Almond
Whole almond
Blanched almond
Flaked almond
Ground almond
Slivered almond
Almond butter
Brazil nut
Cashew
Roasted cashew
Salted cashew
Unsalted cashew
Cashew butter
Walnut
Walnut halves
Walnut pieces
Pecan
Pecan halves
Pistachio
Shelled pistachio
Salted pistachio
Pistachio butter
Hazelnut
Blanched hazelnut
Roasted hazelnut
Hazelnut butter
Macadamia
Macadamia butter
Pine nut
Peanut
Blanched peanut
Roasted peanut
Salted peanut
Dry roasted peanut
Peanut butter
Smooth peanut butter
Crunchy peanut butter
Red skin peanut
Chestnut
Roasted chestnut
Chestnut puree
Marron
Coconut flakes
Desiccated coconut
Shredded coconut
Coconut chips
Coconut milk powder
Pumpkin seed
Pepita
Sunflower seed
Sunflower kernels
Sesame seed
White sesame seed
Black sesame seed
Toasted sesame seed
Hemp seed
Flaxseed
Linseed
Golden linseed
Brown linseed
Ground flaxseed
Chia seed
White chia seed
Black chia seed
Poppy seed
Nigella seed
Fennel seed
Caraway seed
Coriander seed
Cumin seed
Melon seed
Watermelon seed
Pine nut
Tiger nut
Chufa
Lotus seed
Acorn
`);

// ---------------------------------------------------------------------------------------------
// Breakfast foods
// ---------------------------------------------------------------------------------------------

addList('breakfast', `
Corn flakes
Frosted flakes
Bran flakes
Wheat biscuits
Shredded wheat
Muesli
Bircher muesli
Granola
Low sugar granola
Fruit granola
Toasted oat clusters
Porridge oats
Instant porridge pot
Ready brek
Oat bran cereal
Weetabix style wheat cereal
Rice krispies style cereal
Cocoa pops style cereal
Honey loops style cereal
Froot loops style cereal
Sugar puffs style cereal
Cheerios style cereal
Special K style cereal
All bran style cereal
Sultana bran
Cinnamon squares
Maple crunch
Chocolate cereal
Peanut butter cereal
Protein cereal
Keto granola
Gluten free corn flakes
Gluten free granola
Gluten free muesli
Overnight oats
Cheese spread
Peanut butter
Chocolate spread
Hazelnut chocolate spread
Marmalade
Orange marmalade
Thick cut marmalade
Lemon curd
Lime curd
Passionfruit curd
Raspberry jam
Strawberry jam
Blackberry jam
Blackcurrant jam
Apricot jam
Fig jam
Cherry jam
Blueberry jam
Marmalade
Reduced sugar jam
Chia jam
Peanut butter crunch
Almond butter
Cashew butter
Seed butter
Sunflower butter
Tahini spread
Coconut spread
Honey spread
Creamed honey
Breakfast biscuits
Belvita style biscuits
Breakfast bar
Cereal bar
Granola bar
Protein bar
Oat bar
Flapjack
Porridge pot
Microwave porridge
Porridge sachet
Oat drink
Soya drink
Almond drink
Rice drink
Coconut drink
Hazelnut drink
Oat milk barista
Soya milk barista
Instant pancake mix
Pancake mix
Waffle mix
Crepe mix
Maple syrup
Breakfast syrup
Golden syrup
`, { unit: 'g', subcategory: 'breakfast', popularity: 40 });

// ---------------------------------------------------------------------------------------------
// Snacks and confectionery
// ---------------------------------------------------------------------------------------------

addList('snacks', `
Potato crisps
Ready salted crisps
Salt and vinegar crisps
Cheese and onion crisps
Prawn cocktail crisps
Pickled onion crisps
Smoky bacon crisps
Chilli crisps
Paprika crisps
Sea salt crisps
Sea salt and cider vinegar crisps
Truffle crisps
Hand cooked crisps
Tortilla chips
Salted tortilla chips
Salted nachos
Cheese nachos
Chilli nachos
Doritos style chips
Pringles style crisps
Wheat crisps
Snack a jack style rice cakes
Rice cakes
Salted rice cakes
Caramel rice cakes
Popcorn
Sweet popcorn
Salted popcorn
Butter popcorn
Sweet and salty popcorn
Toffee popcorn
Cheese popcorn
Pretzels
Salted pretzels
Chocolate pretzels
Nuts snack mix
Bombay mix
Spicy snack mix
Trail mix
Fruit and nut mix
Wasabi peas
Chilli rice crackers
Prawn crackers
Tapioca crackers
Seaweed snack
Plantain chips
Banana chips
Apple crisps
Vegetable crisps
Beetroot crisps
Pork scratchings
Pork crackling
Beef jerky
Turkey jerky
Vegan jerky
Biltong
Pepperami style snack
Sausage roll snack
Cheese straws
Mini cheddars style crackers
Crackers
Cream crackers
Water biscuits
Cheese biscuits
Ritz style crackers
Saltines
Soda crackers
Graham crackers
Digestive biscuits
Rich tea biscuits
Bourbon biscuits
Custard creams
Chocolate digestives
Hobnobs style oat biscuits
Jammie dodgers style biscuits
Shortbread
Butter shortbread
Chocolate chip cookies
Oat cookies
Ginger nuts
Nice biscuits
Malted milk biscuits
Fig rolls
Garibaldi biscuits
Party rings
Wafers
Chocolate wafer bars
KitKat style wafer
Penguin style bar
Club biscuit
Breakaway bar
Blue riband
Gold bar
Wispa style bar
Aero style bar
Crunchie style bar
Twirl style bar
Flake style bar
Mars bar style chocolate bar
Snickers style bar
Boost bar
Double decker bar
Picnic bar
Lion bar
Yorkie bar
Bounty bar
Mounds style bar
Reese's style peanut butter cups
Peanut brittle
Sesame brittle
Toffee
Toffee fingers
Fudge
Vanilla fudge
Clotted cream fudge
Chocolate fudge
Mint fudge
Turkish delight
Rose Turkish delight
Lemon Turkish delight
Marshmallow
Toasted marshmallow
Gummies
Wine gums
Gummy bears
Gummy worms
Jelly babies
Jelly beans
Gummy sweets
Cola bottles
Sour sweets
Fizzy sweets
Dolly mixture
Liquorice
Black liquorice
Liquorice allsorts
Liquorice twists
Sherbet
Sherbet dip
Sherbet fountain
Parma violets
Fox's glacier mints
Mint imperials
Polo mints
Extra strong mints
After dinner mints
Boiled sweets
Barley sugar
Butterscotch
Werther's style butterscotch
Humbugs
Aniseed balls
Gobstoppers
Chewing gum
Peppermint gum
Mint chewing gum
Bubblegum
Spearmint gum
Nicotine gum
Candy floss
Rock candy
Lollipop
Chupa chups style lollipop
Fruit pastilles
Rowntree's fruit pastilles
Wine gums
Chocolate coins
Chocolate Santa
Chocolate egg
Easter egg
Advent calendar chocolate
Halva
Sesame halva
Chocolate halva
Coconut ice
Tablet
Scottish tablet
Baklava
Turkish baklava
Churros
Doughnut snack
Biscuit selection
Cookie selection
`, { unit: 'pack', subcategory: 'snacks', popularity: 40 });

// ---------------------------------------------------------------------------------------------
// Canned and preserved foods
// ---------------------------------------------------------------------------------------------

addList('canned', `
Canned chopped tomatoes
Canned plum tomatoes
Canned cherry tomatoes
Canned crushed tomatoes
Canned peeled tomatoes
Canned tomato puree
Canned tomato paste
Canned passata
Canned whole tomatoes
Canned sweetcorn
Canned kernel corn
Canned creamed corn
Canned peas
Canned mushy peas
Canned green beans
Canned broad beans
Canned baked beans
Canned red kidney beans
Canned black beans
Canned cannellini beans
Canned haricot beans
Canned butter beans
Canned borlotti beans
Canned pinto beans
Canned chickpeas
Canned lentils
Canned black eyed peas
Canned sliced mushrooms
Canned button mushrooms
Canned straw mushrooms
Canned water chestnuts
Canned bamboo shoots
Canned sliced carrots
Canned peas and carrots
Canned mixed vegetables
Canned ratatouille
Canned potatoes
Canned new potatoes
Canned asparagus
Canned artichoke hearts
Canned palm hearts
Canned olives
Canned black olives
Canned green olives
Canned sliced olives
Canned tuna
Canned tuna in spring water
Canned tuna in brine
Canned tuna in sunflower oil
Canned tuna in olive oil
Canned salmon
Canned sardines
Canned pilchards
Canned mackerel
Canned herring
Canned anchovies
Canned anchovy fillets
Canned crab
Canned prawns
Canned mussels
Canned squid
Canned oysters
Canned clam
Canned chicken
Canned ham
Canned corned beef
Canned spam style pork
Canned beef
Canned pork
Canned sausages
Canned frankfurters
Canned peaches
Canned pears
Canned pineapple
Canned mandarin oranges
Canned fruit cocktail
Canned strawberry
Canned cherry pie filling
Canned apple pie filling
Canned rhubarb
Canned mango
Canned lychee
Canned guava
Canned jackfruit
Canned custard
Canned rice pudding
Canned semolina
Canned coconut milk
Canned coconut cream
Canned soup
Canned tomato soup
Canned mushroom soup
Canned chicken soup
Canned vegetable soup
Canned minestrone
Canned lentil soup
Canned baked bean toast topping
Canned curry
Canned chilli con carne
Canned stew
Canned meatballs
Canned ravioli
Canned spaghetti
Canned macaroni cheese
Canned fish curry
Jarred roasted red peppers
Jarred sun-dried tomatoes
Jarred artichoke hearts
Jarred olives
Jarred capers
Jarred pickled cucumbers
Jarred sauerkraut
Jarred kimchi
Jarred preserved lemons
Jarred sweet piquante peppers
Jarred roasted aubergine
Jarred grilled courgette
Jarred peppers stuffed with cheese
Jarred anchovies
Jarred tuna
Jarred pesto
Jarred pasta sauce
Jarred tomato and basil sauce
Jarred arrabbiata sauce
Jarred bolognese sauce
Jarred curry sauce
Jarred korma sauce
Jarred tikka masala sauce
Jarred sweet and sour sauce
Jarred black bean sauce
Jarred chilli con carne sauce
Jarred fajita sauce
Jarred stir fry sauce
Jarred red cabbage
Jarred pickled onions
Jarred pickled eggs
Jarred pickled gherkins
Jarred pickled jalapenos
Jarred mango chutney
Jarred lime pickle
Jarred onion chutney
Jarred apricot jam
Jarred honey
UHT milk carton
UHT skimmed milk carton
UHT soya milk carton
UHT oat milk carton
UHT almond milk carton
Long life cream
Long life custard
Dried apricots packet
Raisins
Sultanas
Currants
Mixed fruit
Dried banana chips
Dried apple rings
Dried cranberries
Dried goji berries
Dried mulberries
Dried blueberries
Dried cherries
Dried strawberries
Prunes
Pitted prunes
Dried figs
Dried dates
Medjool dates
Deglet noor dates
Dried mango slices
Dried papaya
Dried pineapple rings
Dried coconut strips
Dried mushrooms
Dried porcini
Dried shiitake
Dried wood ear
Dried seaweed
`, { unit: 'can', subcategory: 'canned and preserved', popularity: 42 });

// ---------------------------------------------------------------------------------------------
// Frozen foods
// ---------------------------------------------------------------------------------------------

addList('frozen', `
Frozen peas
Frozen petit pois
Frozen garden peas
Frozen mushy peas
Frozen sweetcorn
Frozen corn on the cob
Frozen baby corn
Frozen green beans
Frozen French beans
Frozen broad beans
Frozen edamame
Frozen soya beans
Frozen mixed vegetables
Frozen vegetable medley
Frozen stir fry vegetables
Frozen California mix
Frozen broccoli
Frozen tenderstem broccoli
Frozen cauliflower
Frozen cauliflower rice
Frozen carrots
Frozen sliced carrots
Frozen diced carrots
Frozen roasted carrots
Frozen parsnips
Frozen Brussels sprouts
Frozen cabbage
Frozen red cabbage
Frozen kale
Frozen spinach
Frozen chopped spinach
Frozen leaf spinach
Frozen leeks
Frozen onions
Frozen diced onion
Frozen sliced mushrooms
Frozen button mushrooms
Frozen peppers
Frozen roasted peppers
Frozen sliced peppers
Frozen vegetable burgers
Frozen vegetable sausages
Frozen meat-free mince
Frozen meat-free chicken pieces
Frozen plant-based nuggets
Frozen falafel
Frozen samosas
Frozen spring rolls
Frozen dumplings
Frozen gyoza
Frozen edamame beans
Frozen okra
Frozen sliced okra
Frozen butternut squash
Frozen cubed squash
Frozen chopped curly kale
Frozen Mediterranean vegetables
Frozen ratatouille mix
Frozen casserole vegetables
Frozen soup vegetables
Frozen peas and carrots
Frozen peas and sweetcorn
Frozen fruit mix
Frozen strawberries
Frozen raspberries
Frozen blueberries
Frozen blackberries
Frozen cherries
Frozen mango
Frozen pineapple
Frozen mixed berries
Frozen summer fruits
Frozen tropical fruit mix
Frozen sliced peaches
Frozen pitted cherries
Frozen smoothie pack
Frozen acai
Frozen dragon fruit
Frozen avocado halves
Frozen banana
Frozen lemon slices
Frozen herbs
Frozen chopped garlic
Frozen chopped chilli
Frozen ginger
Frozen lemongrass
Frozen potato chips
Frozen French fries
Frozen skinny fries
Frozen crinkle cut chips
Frozen wedges
Frozen potato wedges
Frozen roast potatoes
Frozen new potatoes
Frozen mashed potato
Frozen hash browns
Frozen potato smiley faces
Frozen waffle fries
Frozen croquettes
Frozen sweet potato fries
Frozen rice
Frozen egg fried rice
Frozen jasmine rice
Frozen pilau rice
Frozen noodles
Frozen naan bread
Frozen garlic naan
Frozen paratha
Frozen roti
Frozen pizza
Frozen margherita pizza
Frozen pepperoni pizza
Frozen vegetable pizza
Frozen gluten free pizza
Frozen fish fingers
Frozen cod fillets
Frozen haddock fillets
Frozen salmon fillets
Frozen sea bass fillets
Frozen prawns
Frozen king prawns
Frozen raw prawns
Frozen squid
Frozen fish pie mix
Frozen smoked haddock
Frozen white fish
Frozen breaded fish
Frozen chicken nuggets
Frozen chicken strips
Frozen chicken goujons
Frozen chicken breast
Frozen chicken thighs
Frozen chicken kievs
Frozen chicken wings
Frozen burgers
Frozen beef burgers
Frozen chicken burgers
Frozen meatballs
Frozen sausages
Frozen pork sausages
Frozen steak slices
Frozen cornish pasties
Frozen sausage rolls
Frozen pastry
Frozen puff pastry
Frozen filo pastry
Frozen shortcrust pastry
Frozen pizza dough
Frozen bread dough
Frozen ready rolled pastry
Frozen yorkshire puddings
Frozen pancake
Frozen waffles
Frozen croissants
Frozen pain au chocolat
Frozen baguettes
Frozen garlic bread
Frozen cheesecake
Frozen chocolate cake
Frozen brownies
Frozen profiteroles
Frozen apple pie
Frozen fruit pie
Vanilla ice cream
Chocolate ice cream
Strawberry ice cream
Mint choc chip ice cream
Salted caramel ice cream
Cookies and cream ice cream
Pistachio ice cream
Coffee ice cream
Mango sorbet
Lemon sorbet
Raspberry sorbet
Coconut ice cream
Oat milk ice cream
Gelato
Frozen yoghurt
Ice lolly
Fruit ice lolly
Rocket ice lolly
Magnum style ice cream bar
Cornetto style ice cream cone
`, { unit: 'g', subcategory: 'frozen', popularity: 42 });

// ---------------------------------------------------------------------------------------------
// Plant-based and vegan alternatives
// ---------------------------------------------------------------------------------------------

addList('plant_based', `
Soya milk
Sweetened soya milk
Unsweetened soya milk
Oat milk
Barista oat milk
Almond milk
Unsweetened almond milk
Cashew milk
Coconut milk alternative
Rice milk
Hazelnut milk
Hemp milk
Pea milk
Macadamia milk
Soya cream
Oat cream
Coconut cream
Almond cream
Coconut yoghurt
Soya yoghurt
Oat yoghurt
Almond yoghurt
Vegan butter
Plant-based spread
Olive oil spread
Vegan margarine
Vegan cheese
Vegan cheddar
Vegan mozzarella
Vegan cream cheese
Vegan parmesan
Vegan feta
Vegan halloumi
Vegan mayonnaise
Vegan aioli
Vegan pesto
Vegan chocolate
Vegan dark chocolate
Vegan milk chocolate
Vegan white chocolate
Vegan biscuits
Vegan cookies
Vegan cake
Vegan brownies
Vegan sausage
Vegan pork sausage
Vegan Cumberland sausage
Vegan chorizo
Vegan bacon
Vegan ham
Vegan chicken
Vegan chicken breast
Vegan chicken pieces
Vegan burger
Vegan beef-style burger
Vegan mince
Vegan meatballs
Vegan steak
Vegan tuna
Vegan fish fingers
Vegan fish cake
Vegan prawns
Vegan crab
Vegan nuggets
Vegan schnitzel
Vegan kebab
Vegan doner
Vegan chicken strips
Vegan pulled pork
Vegan pulled jackfruit
Seitan
Seitan steak
Seitan roast
Tempeh rashers
Smoked tempeh
Tofu burger
Marinated tofu
Baked tofu
Silken tofu dessert
Soya dessert
Oat dessert
Coconut dessert
Soya condensed milk
Oat condensed milk
Coconut condensed milk
Soya custard
Oat custard
Vegan ice cream
Vegan cheese slices
Vegan pizza
Vegan pie
Vegan pasty
Vegan sausage roll
Vegan quiche
Vegan scotch egg
Vegan protein powder
Soya protein isolate
Pea protein powder
Rice protein powder
Hemp protein powder
Vegan meal replacement
Plant-based milk powder
Aquafaba
Flax egg
Chia egg
Vegan stock cube
Vegan bouillon
Vegan gravy granules
Vegan worcestershire sauce
Vegan oyster sauce
Vegan fish sauce
Vegan honey alternative
Rice syrup
Agave syrup
Date syrup
Coconut nectar
Vegan pesto
Vegan tzatziki
Vegan tzatziki style dip
Vegan queso
Vegan cheese sauce
Vegan carbonara sauce
Vegan bolognese sauce
Vegan mac and cheese
Vegan chicken-style slices
Plant-based mince
Plant-based meatball
Plant-based burger patty
Plant-based sausage roll
`, { unit: 'pack', subcategory: 'plant-based', popularity: 35 });

// ---------------------------------------------------------------------------------------------
// Drinks, juices, teas and coffees
// ---------------------------------------------------------------------------------------------

addList('drinks', `
Coffee
Tea
Still water
Sparkling water
Spring water
Mineral water
Distilled water
Tonic water
Slimline tonic water
Soda water
Club soda
Elderflower cordial
Lime cordial
Orange cordial
Blackcurrant cordial
Raspberry cordial
Ginger cordial
Rose cordial
Orange squash
Lemon squash
Blackcurrant squash
Apple squash
Orange juice
Fresh orange juice
Concentrated orange juice
Apple juice
Cloudy apple juice
Cranberry juice
Grapefruit juice
Pineapple juice
Tomato juice
Carrot juice
Beetroot juice
Mixed vegetable juice
Mango juice
Passion fruit juice
Lychee juice
Guava juice
Pomegranate juice
Cherry juice
Prune juice
Grape juice
Coconut water
Lemonade
Cloudy lemonade
Pink lemonade
Traditional lemonade
Ginger ale
Ginger beer
Cola
Diet cola
Zero sugar cola
Lemon and lime soda
Orange soda
Root beer
Cream soda
Dandelion and burdock
Vimto style cordial
Lucozade style energy drink
Energy drink
Zero sugar energy drink
Sports drink
Electrolyte drink
Protein drink
Meal replacement shake
Kombucha
Ginger kombucha
Milk alternative drink
Flavoured milk
Chocolate milk
Strawberry milk
Banana milk
Iced coffee
Cold brew coffee
Instant coffee
Ground coffee
Coffee beans
Decaffeinated coffee
Espresso roast coffee
Filter coffee
Cafetiere coffee
Americano pods
Espresso pods
Decaf coffee pods
Coffee pods
Cappuccino sachets
Latte sachets
Mocha sachets
Hot chocolate
Drinking chocolate
Malted milk drink
Horlicks style drink
Ovaltine style drink
Tea bags
Breakfast tea
English breakfast tea
Earl grey tea
Assam tea
Darjeeling tea
Ceylon tea
Decaffeinated tea
Green tea
Green tea bags
Jasmine tea
White tea
Oolong tea
Pu-erh tea
Matcha powder
Chai tea
Masala chai
Peppermint tea
Chamomile tea
Ginger tea
Lemon and ginger tea
Fennel tea
Dandelion tea
Nettle tea
Rooibos tea
Hibiscus tea
Fruit tea
Berry infusion
Herbal tea
Sleep tea
Detox tea
Loose leaf tea
Ice tea
Peach iced tea
Lemon iced tea
Beer
Lager
Pilsner
Ale
Pale ale
India pale ale
Stout
Porter
Bitter
Cider
Dry cider
Sweet cider
Pear cider
Alcohol free beer
Alcohol free lager
Alcohol free cider
Red wine
White wine
Rose wine
Sparkling wine
Champagne
Prosecco
Cava
Port
Sherry
Marsala
Madeira
Vermouth
Sake
Cooking wine
Rice wine
Mirim
Shaoxing wine
Brandy
Cognac
Whisky
Bourbon
Rye whiskey
Irish whiskey
Vodka
Gin
Rum
White rum
Dark rum
Tequila
Mezcal
Triple sec
Cointreau style liqueur
Coffee liqueur
Baileys style liqueur
Amaretto
Limoncello
Sambuca
Pernod
Pastis
Pimm's style drink
Tonic syrup
Bitters
Angostura bitters
Cocktail mixer
Margarita mixer
Mojito mixer
Strawberry daiquiri mixer
Ice cubes
Crushed ice
Party ice
`, { unit: 'bottle', subcategory: 'drinks', popularity: 45 });

// ---------------------------------------------------------------------------------------------
// International and speciality foods
// ---------------------------------------------------------------------------------------------

const internationalByCuisine: Array<[string, string]> = [
  ['Mediterranean', `
Bottarga
Nduja
Sobrasada
Pancetta arrotolata
Guanciale
Lardo
Miele di acacia
Aceto balsamico tradizionale
Olio extravergine di oliva
Passata rustica
Conserva di pomodoro
Caciocavallo ragusano
Pecorino di fossa
Bottarga di muggine
Colatura di alici
Mostarda di Cremona
Mostarda di frutta
Giardiniera
Caponata
Arancini
Cannoli shells
Pizzelle
Taralli
Focaccia genovese
Piadina
Tigelle
Crescentina
Pappa al pomodoro mix
Ribollita mix
Minestrone mix
Orzo perlato
Fregola
Malloreddus
Culurgiones
Pecorino sardo
Ricotta infornata
`],
  ['Middle Eastern', `
Tahini
Tahini halva
Dukkah
Za'atar
Sumac
Ras el hanout
Harissa
Harissa paste
Chermoula marinade
Preserved lemon
Labneh
Halloumi
Shanklish
Akkawi cheese
Nabulsi cheese
Ful medames
Foul mudammas
Musabbaha
Hummus with tahini
Mutabbal
Baba ganoush
Muhammara
Toum
Garlic toum
Kibbeh
Kibbeh mix
Falafel
Falafel mix
Tabbouleh mix
Fattoush dressing
Pomegranate molasses
Date molasses
Grape molasses
Rose water
Orange blossom water
Mastic
Mahlab
Pistachio halva
Sesame halva
Baklava
Kunafa
Basbousa
Maamoul
Ka'ak
Markook bread
Taboon bread
Laffa bread
Saj bread
Mansaf spice
Kabsa spice
Biryani spice
Shawarma spice
Kebab spice
Kofta spice
Sumac onions
Torshi
Pickled turnip
Pickled mango
Amlou
Argan oil
Couscous royal
Mrouzia spice
`],
  ['African', `
Berbere
Mitmita
Shiro powder
Injera
Teff flour
Niter kibbeh
Awaze paste
Doro wat spice
Misir wot spice
Jollof rice seasoning
Suya spice
Yaji spice
Egusi seed
Egusi powder
Ogbono seed
Palm oil
Palm nut soup base
Groundnut soup base
Fufu flour
Cassava flour
Plantain flour
Gari
Eba flour
Pounded yam flour
Banku mix
Kenkey
Kofta spice
Bobotie spice
Boerewors spice
Chakalaka
Mrs Ball's style chutney
Biltong spice
Peri peri seasoning
Piri piri sauce
Pili pili
Nile perch
Stockfish
Crayfish powder
Locust bean seasoning
Iru
Ogiri
Dawadawa
Tamarind paste
Hibiscus calyces
Zobo drink mix
Chin chin
Puff puff mix
Mandazi
Koeksister
Melktert mix
Sosatie spice
Cape Malay curry powder
Harissa du Cap
Chermoula paste
Ras el hanout Moroccan
Preserved lemons
`],
  ['Latin American', `
Masa harina
Masa lista
Corn husk
Banana leaf
Achiote paste
Annatto seeds
Chipotles in adobo
Chipotle paste
Ancho chilli
Guajillo chilli
Pasilla chilli
Mulato chilli
Cascabel chilli
Arbol chilli
Morita chilli
Chipotle morita
Habanero paste
Aji amarillo paste
Aji panca paste
Rocoto paste
Panca chilli
Aji mirasol
Huacatay paste
Peruvian yellow chilli paste
Lomo saltado sauce
Ceviche marinade
Leche de tigre
Chicha morada concentrate
Lucuma powder
Maca powder
Camu camu powder
Cacao paste
Cacao mass
Mole poblano paste
Mole verde paste
Mole negro paste
Doña Maria style mole
Salsa verde jarred
Salsa roja jarred
Salsa macha
Tomatillo
Huitlacoche
Nopales
Nopal cactus
Chayote
Jicama
Yuca
Cassava
Malanga
Boniato
Batata
Platano
Plantain
Chorizo fresco
Longaniza
Morcilla sausage
Chorizo criollo
Chimichurri mix
Empanada pastry
Arepa flour
Panela
Piloncillo
Dulce de leche
Alfajor
Dulce de membrillo
Quince paste
Cajeta
Tres leches mix
Flan mix
Tortilla press
Tostada
Taco shells
Corn tortillas
Flour tortillas
Cochinita pibil spice
Barbacoa spice
Birria spice
Fajita seasoning
Adobo paste
Sazon seasoning
Sofrito
Recaito
Goya style seasoning
Packed capers
Pimento stuffed olives
`],
  ['East and South East Asian', `
Gochujang
Gochugaru
Doenjang
Ssamjang
Miso paste
White miso
Red miso
Yellow miso
Instant miso soup
Wakame seaweed
Dried wakame
Nori sheets
Yaki nori
Kombu
Dashi packet
Bonito flakes
Katsuobushi
Sesame oil
Toasted sesame seeds
Nori furikake
Furikake
Shichimi togarashi
Mirin
Sake cooking wine
Rice vinegar
Seasoned rice vinegar
Ponzu
Yuzu juice
Yuzu kosho
Wasabi paste
Pickled ginger
Sushi rice
Sushi vinegar
Panko breadcrumbs
Tempura flour
Okonomiyaki flour
Takoyaki mix
Udon noodles
Soba noodles
Somen noodles
Ramen noodles
Instant ramen multipack
Chow mein noodles
Hokkien noodles
Rice noodles
Rice paper wrappers
Wonton wrappers
Gyoza wrappers
Spring roll wrappers
Bamboo shoots
Water chestnuts
Straw mushrooms
Enoki mushrooms
Shiitake mushrooms
Black fungus
Wood ear mushrooms
Oyster sauce
Hoisin sauce
Black bean paste
Doubanjiang
Chilli bean sauce
Sweet bean sauce
Tianmianjiang
Shaoxing wine
Sichuan peppercorns
Star anise
Five spice
White pepper
Black vinegar
Chinkiang vinegar
Sesame paste
Chilli oil
Crispy chilli oil
Lao Gan Ma style chilli oil
Sambal oelek
Sambal belacan
Kecap manis
Ketjap manis
Kecap asin
Shrimp paste
Belacan
Pandan extract
Pandan leaf
Coconut cream
Coconut milk
Laksa paste
Rendang paste
Nasi goreng paste
Satay paste
Tom yum paste
Tom kha paste
Thai green curry paste
Thai red curry paste
Massaman curry paste
Panang curry paste
Thai basil
Fish sauce
Tamarind paste
Palm sugar
Gula melaka
Jaggery
Tapioca pearls
Honey tapioca pearls
Mango puree
Sticky rice
Coconut sticky rice mix
Kaffir lime leaves
Lemongrass
Galangal
Turmeric
`],
  ['South Asian', `
Garam masala
Chaat masala
Amchoor
Anardana
Kasuri methi
Ajwain
Carom seeds
Black cardamom
Green cardamom
Cinnamon bark
Ceylon cinnamon
Cloves
Black cumin
Shahi jeera
Kalonji
Nigella seeds
Fenugreek seeds
Mustard seeds
Yellow mustard seeds
Brown mustard seeds
Red chilli powder
Kashmiri chilli powder
Deggi mirch
Turmeric powder
Sambar powder
Rasam powder
Madras curry powder
Korma curry powder
Tikka spice mix
Tandoori spice mix
Biryani masala
Pulao masala
Chana masala
Rajma masala
Pav bhaji masala
Garam masala whole spices
Panch phoran
Bengali five spice
Dabeli masala
Vada pav chutney
Green chutney
Tamarind chutney
Mint chutney
Mango chutney
Lime pickle
Mango pickle
Chilli pickle
Mixed pickle
Garlic pickle
Amla pickle
Papadum
Papad
Far-far
Bhujia
Sev
Murukku
Chakli
Namkeen
Bombay mix
Pani puri kit
Golgappa kit
Dosa batter
Idli batter
Uttapam mix
Appam batter
Idiyappam flour
Puttu flour
Pathiri flour
Ragi flour
Jowar flour
Bajra flour
Gram flour
Besan
Rice flour
Sooji
Rava
Semolina coarse
Sabudana
Tapioca pearls
Poha
Flattened rice
Murmura
Puffed rice
Jaggery
Panela
Gur
Khoya
Mawa
Paneer
Ghee
Clarified butter
Coconut chutney powder
Curry leaves
Fresh curry leaves
Dried curry leaves
Bamboo shoot pickle
Paan leaf
Betel leaf
`],
  ['European and Eastern European', `
Sauerkraut
Fermented cabbage
Kimchi
Pickled cucumbers
Cornichons
Gherkins in brine
Pickled mushrooms
Pickled tomatoes
Pickled chillies
Ajvar
Pindjur
Lutenica
Kyopoolu
Zacusca
Ikra
Eggplant caviar
Kashkaval
Bryndza
Feta barrel
Sirene
Kasseri
Graviera
Halloumi
Olives Kalamata
Olives Halkidiki
Tahini
Halva
Loukoumi
Rakomelo
Mastika
Ouzo
Tsipouro
Metaxa
Baklava
Kataifi
Galaktoboureko
Spanakopita
Tiropita
Bougatsa
Horiatiki seasoning
Gyros seasoning
Souvlaki marinade
Tzatziki
Borscht mix
Beetroot kvass
Rye bread
Borodinsky bread
Strudel pastry
Pierogi
Pelmeni
Vareniki
Cabbage rolls
Haluski
Bigos
Kielbasa
Sauerkraut juice
Smetana
Tvorog
Sirniki mix
Blini mix
Kasha
Buckwheat groats
Poppy seed filling
Povidel
Condensed milk
Salo
Smoked pork fat
Lard
Paprika
Hungarian paprika
Szeged paprika
Lecso
Goulash paste
Tokaji
Unicum
Soproni
Palinka
Kurtoskalacs
Lango
Trdelník
Knedliky
Bramborak
Kyselo
Kvas
Kefir
Ryazhenka
Kompot
Sbiten
`],
];

for (const [cuisine, text] of internationalByCuisine) {
  for (const item of lines(text)) {
    add('international', item, { unit: 'pack', subcategory: cuisine.toLowerCase(), cuisine });
  }
}

// ---------------------------------------------------------------------------------------------
// Cleaning supplies
// ---------------------------------------------------------------------------------------------

const cleaningSurfaces = [
  'Kitchen', 'Bathroom', 'Floor', 'Glass', 'Oven', 'Hob', 'Drain', 'Toilet', 'Carpet',
  'Upholstery', 'Wood', 'Stainless steel', 'Tile', 'Sink', 'Shower', 'Fridge', 'Microwave',
  'Washing machine', 'Dishwasher', 'Window', 'Mirror', 'Leather', 'Grout', 'BBQ', 'Patio',
];
const cleaningForms = ['Cleaner', 'Spray', 'Wipes', 'Foam cleaner', 'Descaler', 'Polish'];
for (const surface of cleaningSurfaces) {
  for (const form of cleaningForms) {
    add('cleaning', `${surface} ${form.toLowerCase()}`, { unit: 'bottle', subcategory: 'surface cleaners' });
  }
}

addList('cleaning', `
Washing-up liquid
Lemon washing-up liquid
Antibacterial washing-up liquid
Dishwasher tablets
Dishwasher pods
Dishwasher salt
Dishwasher rinse aid
Dishwasher cleaner
Rinse aid
Washing powder
Washing liquid
Non-bio washing powder
Bio washing powder
Colour washing liquid
Wool wash
Delicates wash
Fabric softener
Conditioner
Scent booster
Stain remover
Stain remover spray
Oxi powder
Bleach
Thin bleach
Thick bleach
White vinegar
Bicarbonate of soda
Soda crystals
Mould remover
Mould and mildew spray
Limescale remover
Kettle descaler
Coffee machine descaler
Drain unblocker
Drain cleaner granules
Plunger
Toilet cleaner
Toilet bleach
Toilet rim block
Loo rolls
Bin bags
Bin liners
Swing bin liners
Compostable bin bags
Recycling bags
Food waste bags
Caddy liners
Air freshener
Room spray
Plug-in air freshener
Reed diffuser
Candle
Scented candle
Carpet freshener
Carpet cleaner
Carpet stain remover
Upholstery cleaner
Leather cleaner
Wood floor cleaner
Laminate floor cleaner
Tile cleaner
Grout cleaner
Glass cleaner
Window cleaner
Mirror cleaner
Stainless steel cleaner
Oven cleaner
Oven rack cleaner
Hob cleaner
Induction hob cleaner
Gas hob cleaner
Microwave cleaner
Fridge cleaner
Freezer cleaner
BBQ cleaner
Patio cleaner
Decking cleaner
Garden furniture cleaner
Bike cleaner
Car shampoo
Car wax
Screen wash
Anti-freeze
Pest control spray
Fly spray
Ant powder
Ant bait station
Mouse trap
Rat trap
Moth balls
Wasp trap
Snail pellets
Weed killer
Plant food
Multi-surface polish
Furniture polish
Wood polish
Brass polish
Silver polish
Floor polish
Stone polish
Shoe polish
Leather polish
Metal polish
Glass cloth
Microfibre cloth
Duster
Feather duster
Kitchen roll
Paper towel
Paper towel roll
J cloth
Sponge
Scourer
Steel wool
Wire wool
Lint roller
Lint roller refill
Rubber gloves
Marigold gloves
Dish cloth
Tea towel
Mop
Mop refill
Broom
Dustpan
Dustpan and brush
Bucket
Washing up bowl
Dish rack
Dish brush
Bottle brush
Toilet brush
Toilet brush holder
Scrubbing brush
Floor brush
Window squeegee
Squeegee
Spray bottle
Trigger spray bottle
Cleaning caddy
Laundry basket
Laundry bag
Pegs
Clothes pegs
Washing line
Ironing board
Ironing board cover
Stain remover pen
Dryer sheets
Dryer balls
Wool dryer balls
`, { unit: 'bottle', subcategory: 'cleaning', popularity: 40 });

// ---------------------------------------------------------------------------------------------
// Kitchen consumables
// ---------------------------------------------------------------------------------------------

addList('kitchen_consumables', `
Aluminium foil
Foil roll
Heavy duty foil
Baking paper
Baking parchment sheet
Wax paper
Greaseproof paper
Cling film
Cling film refill
Freezer bags
Freezer bags small
Freezer bags large
Zip lock bags
Zip lock bags small
Zip lock bags large
Sandwich bags
Food storage bags
Silicone food bags
Cling film dispenser
Kitchen roll
Kitchen roll extra absorbent
Kitchen roll recycled
Paper towels
Paper napkins
Prepared parchment round
Cake tin liner
Slow cooker liner
Air fryer liner
Baking paper muffin cases
Paper straws
Cocktail sticks
Skewers
Bamboo skewers
Metal skewers
Wooden toothpicks
Cling film wrap
Bin liners
Kitchen bin bags
Food waste caddy liners
Coffee filters
Coffee filter papers
Reusable coffee filter
Tea filters
Empty tea bags
Kettle descaler sachets
Water filter cartridge
Fridge deodoriser
Egg box
Ice cube tray
Ice cube bags
Popcorn bags
Roasting bags
Oven bags
Brine bag
Piping bags
Disposable piping bags
Piping nozzles
Cupcake cases
Loaf cases
Pie dish foil
Foil trays
Takeaway containers
Food containers
Glass food containers
Lunch boxes
Sandwich box
Ice pack
Cool bag
Cool pack
Vacuum sealer bags
Vacuum sealer rolls
Jar labels
Freezer labels
Chalk labels
Kitchen timer battery
Kitchen scale battery
Cling film cutter
`, { unit: 'pack', subcategory: 'kitchen consumables', popularity: 35 });

// ---------------------------------------------------------------------------------------------
// Toiletries and common household essentials
// ---------------------------------------------------------------------------------------------

addList('toiletries_household', `
Toilet roll
Toilet tissue
Recycled toilet roll
Luxury toilet roll
Andrex style toilet roll
Kitchen towel roll
Hand wash
Liquid hand soap
Foaming hand soap
Antibacterial hand wash
Bar soap
Antibacterial bar soap
Castile soap
Aleppo soap
Dove style beauty bar
Shower gel
Body wash
Moisturising body wash
Exfoliating shower gel
Shampoo
Dry shampoo
Anti-dandruff shampoo
Volumising shampoo
Colour protect shampoo
Baby shampoo
Conditioner
Leave-in conditioner
Hair mask
Hair oil
Argan hair oil
Coconut hair oil
Hair serum
Hair gel
Hair wax
Hair mousse
Hairspray
Hair dye
Root touch up
Bleach hair kit
Deodorant
Roll-on deodorant
Antiperspirant spray
Antiperspirant stick
Natural deodorant
Body spray
Perfume
Eau de parfum
Aftershave
Shaving foam
Shaving gel
Shaving soap
Razor
Disposable razor
Razor blades
Cartridge razor refill
Electric shaver cleaner
Beard oil
Beard balm
Beard wash
Moustache wax
Toothpaste
Whitening toothpaste
Sensitive toothpaste
Fluoride toothpaste
Children's toothpaste
Toothbrush
Soft toothbrush
Electric toothbrush head
Interdental brushes
Dental floss
Floss picks
Mouthwash
Breath strips
Denture tablets
Denture adhesive
Tongue scraper
Face wash
Facial cleanser
Micellar water
Toner
Facial moisturiser
Day cream
Night cream
Eye cream
Facial serum
Face mask
Sheet mask
Exfoliating scrub
Facial wipes
Cleanser wipes
Primer
Foundation
Concealer
Powder
Blusher
Bronzer
Highlighter
Mascara
Eyeliner
Eyeshadow
Lipstick
Lip liner
Lip gloss
Lip balm
SPF lip balm
Makeup remover pads
Cotton wool pads
Cotton buds
Cotton pads
Body lotion
Body moisturiser
Body butter
Hand cream
Foot cream
Cuticle oil
Nail polish
Nail polish remover
Nail clippers
Nail file
Tweezers
Scissors
Nail scissors
Sunscreen
Sun cream
After sun
Tanning lotion
Self tan
Fake tan remover
Insect repellent
Relief bite cream
Cold sore cream
Antiseptic cream
Savlon style cream
Plasters
Plaster strips
Blister plasters
Bandage
Elastic bandage
Dressing pad
Medical tape
Sterile wipes
Pain relief tablets
Paracetamol
Ibuprofen
Aspirin
Antihistamine tablets
Heartburn tablets
Rennie style tablets
Rehydration sachets
Vitamin C tablets
Multivitamin
Vitamin D tablets
Iron tablets
Folic acid tablets
Magnesium tablets
Zinc tablets
Probiotic capsules
Fish oil capsules
Pregnancy test
Ovulation test
Contraceptive pills
Sanitary pads
Sanitary towels
Tampons
Menstrual cup
Panty liners
Incontinence pads
Nappies
Nappy pants
Baby wipes
Baby lotion
Baby shampoo
Baby bath
Baby oil
Baby powder
Barrier cream
Muslin cloth
Dummies
Soothers
Wet wipes
Antibacterial wipes
Surface wipes
Kitchen wipes
Bathroom wipes
Flushable wipes
Hand sanitizer
Hand gel
Face masks
Disposable gloves
Nitrile gloves
Latex gloves
Rubber gloves
First aid kit
Safety pins
Sewing kit
Torch batteries
AA batteries
AAA batteries
9V batteries
Button cell batteries
Light bulbs
LED bulb
Candle
Tea lights
Matches
Lighter
Air freshener refill
Toilet rim block refill
Dishwasher salt refill
Water filter refill
Fridge filter
Vacuum bags
Vacuum filter
`, { unit: 'pack', subcategory: 'toiletries and household', popularity: 35 });

// ---------------------------------------------------------------------------------------------
// Additional curated coverage (regional produce, cheeses, bakery, pantry and household)
// ---------------------------------------------------------------------------------------------

addList('produce', `
Acerola cherry
Asian pear
Breadnut
Canistel
Cherimoya
Custard apple
Feijoa
Horned melon
Jabuticaba
Longan
Loquat
Mamey sapote
Mangosteen
Nance
Noni
Prickly pear
Rambutan
Sapodilla
Soursop
Sugar apple
Tamarillo
White sapote
Yuzu
Buddha hand citron
Meyer lemon
Seville orange
Blood orange
Cara cara orange
Kaffir lime
Bergamot
Sudachi
Kabosu
Pummelo
Tangelo
Minneola
Dried sour cherry
Dried pear
Dried peach
Dried persimmon
Dried cantaloupe
Dried strawberry
Freeze dried raspberry
Freeze dried strawberry
Freeze dried mango
`, { unit: 'piece', subcategory: 'fruit' });

addList('produce', `
Amaranth leaf
Angled luffa
Arracacha
Artichoke heart fresh
Ash gourd
Bamboo shoots fresh
Banana flower
Bitter gourd
Bok choy baby
Bottle gourd
Breadfruit
Broccoli rabe
Broccoli romanesco
Brussels tops
Cabbage heart
Cactus pad
Celeriac remoulade base
Chayote squash
Cherry tomato on vine
Chicory witloof
Chinese artichoke
Chinese celery
Chinese chives
Collard
Corn baby
Cress curly
Cress garden
Cucamelon
Daikon radish
Dandelion leaf
Drumstick pods
Earth chestnut
Elephant garlic
Endive curly
Fennel fronds
Fiddlehead fern
French breakfast radish
Galangal fresh
Garlic scape
Ginger young
Green almond
Green garlic
Hearts of palm fresh
Horseradish root
Jerusalem artichoke
Jicama root
Kale cavolo nero
Kale red Russian
Kohlrabi green
Kohlrabi purple
Lotus root fresh
Mizuna red
Mustard leaf red
Napa cabbage baby
New Zealand spinach
Oca
Oyster leaf
Parsley root
Pea tendrils
Peppercorn green fresh
Plantain green
Purslane green
Radicchio tardivo
Radish watermelon
Romanesco broccoli
Salsify
Scorzonera
Sea beet
Shallot banana
Soko
Spinach red vein
Squash delicata
Squash hubbard
Squash sweet dumpling
Taro leaves
Tatsoi red
Tomatillo fresh
Turnip tops
Water chestnut fresh
Watercress wild
Wax gourd
White asparagus
Yam daikon
Yam name
Yuca root
Zucchini flower
`, { unit: 'piece', subcategory: 'vegetables' });

addList('dairy_eggs', `
Abbaye de Citeaux
Abbaye de Tamie
Aisy Cendre
Ami du Chambertin
Anneau du Vic-Bilh
Asiago Pressato
Asiago d'Allevo
Banon au marc
Bleu de Gex
Bleu de Laqueuille
Bleu de Septmoncel
Boulette d'Avesnes
Bouton de Culotte
Brie de Nangis
Brillat-Savarin affine
Camembert au Calvados
Cantal jeune
Cantal entre-deux
Cantal vieux
Carré de l'Est
Carré du Vin
Chabichou
Charmoix
Chevre buche
Chevre cendre
Civray
Crottin de Chavignol affiné
Cure Nantais
Dauphin
Dreux a la feve
Emmental de Savoie
Emmental grand cru
Epoisses au Chablis
Feuille de Dreux
Fontainebleau
Fougerus
Gaperon
Grin d'Canaille
Langres affine
Le Bougnat
Ligueil
Livarot au cidre
Machecoulais
Maroilles
Maroilles fermier
Mimolette extra vieille
Mont d'Or
Morbier fermier
Mothe Saint Heray
Munster fermier
Nantais
Olivet cendre
Ossau-Iraty affiné
Pavé d'Auge
Pavé de Moyaux
Pelardon des Cevennes
Petit Livarot
Pierre d'Amour
Pouligny Saint Pierre
Reblochon fermier
Rocamadour
Rollot
Saint-Florentin
Saint-Marcellin affine
Saint-Nectaire
Sainte-Maure cendre
Salers affine
Sancerre
Selles sur Cher
Tome des Bauges
Tome de Savoie
Valencay fermier
Vacherin du Haut-Doubs
Venaco
Banon de Provence
Crottin de Chavignol DOP
Pecorino di Amatrice
Pecorino di Pienza
Pecorino di Carmasciano
Pecorino di Farindola
Pecorino di Moliterno
Caciocavallo silano DOP
Caciocavallo di Agnone
Burrata di Andria
Burrata pugliese
Stracciatella di bufala
Treccia di mozzarella
Mozzarella di bufala campana
Provola delle Madonie
Provola affumicata
Scamorza bianca
Scamorza affumicata
Toma del Mottarone
Toma piemontese invecchiata
Raschera di montagna
Bettelmatt
Formai de Mut
Puzzone di Moena
Spressa delle Giudicarie
Nostrano valsugana
Vezzena
Asiago stravecchio
Morlacco del Grappa
Bastardo del Grappa
Malga dei Sette Comuni
Monte Veronese
Provolone dolce
Provolone piccante
Caciocavallo impiccato
Canestrato di Moliterno
Pecorino romano da tavola
Pecorino sardo maturo
Fiore sardo
Casizolu
Ascasciu
Testun
Brossa
Murazzano
Roccaverano
Bruss
Toma di Busca
Toma di Lanzo
Toma del lait brusc
`, { unit: 'g', subcategory: 'cheese' });

addList('bakery', `
Baguette tradition
Campagne loaf
Pain de mie
Pain aux cereales
Pain de seigle
Pain complet
Pain brioche
Pain au lait
Pain viennois
Ficelle
Baton de fromage
Gougere
Feuillete
Palmier
Sablé Breton
Kouign-amann
Far Breton
Clafoutis batter
Canele
Madeleine
Financier
Biscuit Joconde
Genoise sponge
Sacher torte
Linzer torte
Stollen
Panettone
Pandoro
Colomba
Panforte
Cantucci
Biscotti
Amaretti
Savoiardi
Ladyfingers
Boudoir biscuits
Langues de chat
Tuile
Cigarette russe
Meringue nest
Pavlova base
Choux bun
Eclair shell
Profiterole shell
Paris-Brest ring
Saint-Honore
Mille-feuille
Napoleon pastry
Croissant aux amandes
Chausson aux pommes
Soda farl
Potato bread
Bannock
Wheaten bread
Floury bap
Morning roll
Buttery
Rowie
Scottish bap
Staffordshire oatcake
Derbyshire oatcake
Crumpet ring
Pikelet
Welsh cake
Bara brith
Barmbrack
Irish soda farl
Boxty
Potato farl
Blaa
Bun brack
Simnel cake
Dundee cake
Fruit cake
Christmas cake
Christmas pudding
Yule log
Birthday sponge
Angel cake
Arctic roll
Swiss roll
Roulade
Bathtub bun
Iced finger
Doughnut ring
Berliner
Krapfen
Jelly doughnut
Bomboloni
Zeppole
Churro loop
Bunuelo
Picarones
`, { unit: 'piece', subcategory: 'bakery' });

addList('seafood', `
Barramundi
Barramundi fillet
Bluefish
Bonito
Branzino
Butterfish
Capelin
Cisco
Croaker
Cuttlefish fresh
Dogtooth tuna
Escolar
Garfish
Giant trevally
Golden snapper
Grouper
Grouper fillet
Hoki
Hoki fillet
Icefish
Jackfish
Japanese amberjack
Kampachi
King mackerel
Lake trout
Lumpfish
Mahi mahi
Mahi mahi fillet
Milkfish
Opah
Orange roughy
Oreo dory
Patagonian toothfish
Pink salmon
Queenfish
Rockfish
Sablefish
Sailfish
Sand eel
Sardine fresh
Scallop roe on
Sea trout
Shad
Silver pomfret
Snook
Sockeye salmon
Sprat fresh
Stone bass
Sturgeon
Swordfish steak
Threadfin
Tigerfish
Tuna loin
Tuna steak
Yellowfin tuna
Yellowtail
Zander fillet
Abalone fresh
Ark shell
Blood cockle
Dungeness crab claw
European lobster
Giant clam
Gooseneck barnacle
Green lip mussel
Horse mussel
King scallop
Mantis shrimp
Mediterranean mussel
New Zealand mussel
Norway lobster
Oyster rock
Pacific saury
Periwinkle
Pink shrimp
Red shrimp
Rock shrimp
Sand crab
Sea snail
Soft shell clam
Spanner crab
Spider crab
Stone crab
Surf clam
Sweet shrimp
Velvet crab
White shrimp
`, { unit: 'g', subcategory: 'fish and shellfish' });

addList('drinks', `
Rooibos chai
Matcha latte powder
Hojicha tea
Genmaicha tea
Sencha tea
Gyokuro tea
Bancha tea
Lapsang souchong tea
Smoked tea
Irish breakfast tea
Scottish breakfast tea
English afternoon tea
Russian caravan tea
Prince of Wales tea
Lady Grey tea
Lemon verbena tea
Lemongrass tea
Rosehip tea
Hibiscus flower tea
Nettle leaf tea
Peppermint leaf tea
Liquorice tea
Turmeric latte mix
Golden milk powder
Beetroot latte powder
Mushroom coffee
Chicory coffee
Dandelion coffee
Barley cup
Carob drink
Tiger nut milk drink
Horchata
Agua fresca
Jamaica drink
Tamarind drink
Mango lassi
Sweet lassi
Salted lassi
Doogh
Ayran
Kefir drink
Water kefir
Soya milkshake
Oat milkshake
Banana milkshake
Vanilla milkshake
Strawberry milkshake
Chocolate milkshake
Cold brew tea
Sparkling tea
Sparkling coffee
Espresso tonic
Yuzu soda
Lychee soda
Passionfruit soda
Grapefruit soda
Bitter lemon
Bitter orange
Ginger shot
Turmeric shot
Aloe vera drink
Coconut water with lime
Maple water
Birch water
Artesian water
Volvic style mineral water
San Pellegrino style sparkling water
Perrier style sparkling water
Highland spring style water
Alkaline water
Electrolyte water
Tonic syrup light
Elderflower sparkling pressé
Raspberry sparkling pressé
Cranberry sparkling pressé
Apple sparkling juice
Grape sparkling juice
Non-alcoholic spirits
Non-alcoholic gin
Non-alcoholic vodka
Non-alcoholic rum
Non-alcoholic aperitif
Bitter aperitif
Orange aperitif
Herbal liqueur
Elderflower liqueur
Sloe gin
Damson gin
Limoncello cream
Amaretto sour mix
Whisky sour mix
Old fashioned mix
Negroni mix
Espresso martini mix
Pina colada mix
Sex on the beach mix
Blue curacao
Creme de cassis
Creme de menthe
Grand Marnier style liqueur
Drambuie style liqueur
Tia Maria style liqueur
Kahlua style liqueur
Sweet vermouth
Dry vermouth
White port
Ruby port
Tawny port
Cream sherry
Fino sherry
Amontillado sherry
Oloroso sherry
Madeira wine
Marsala wine
Rice cooking wine
Shaoxing cooking wine
Sake cooking
Plum wine
Umeshu
Soju
Baijiu
Awamori
Makgeolli
Hard seltzer
Hard lemonade
Alcoholic ginger beer
`, { unit: 'bottle', subcategory: 'drinks' });

addList('frozen', `
Frozen spinach balls
Frozen creamed spinach
Frozen broccoli florets
Frozen romanesco
Frozen cauliflower florets
Frozen purple sprouting broccoli
Frozen asparagus
Frozen artichoke hearts
Frozen petit pois with mint
Frozen peas with butter
Frozen corn kernels
Frozen sweetcorn cobettes
Frozen mixed peppers
Frozen diced peppers
Frozen sliced onions
Frozen pearl onions
Frozen chopped celery
Frozen diced swede
Frozen chopped kale
Frozen spring greens
Frozen cabbage leaves
Frozen vine leaves
Frozen banana chunks
Frozen mango chunks
Frozen pineapple chunks
Frozen papaya chunks
Frozen passionfruit pulp
Frozen pomegranate seeds
Frozen acai puree
Frozen soursop pulp
Frozen durian
Frozen lychee
Frozen rambutan
Frozen guava pulp
Frozen coconut chunks
Frozen smoothie cubes
Frozen yoghurt bark
Frozen chocolate covered banana
Frozen protein balls
Frozen bao buns
Frozen dumpling wrappers
Frozen gyudon bowls
Frozen teriyaki chicken
Frozen sweet and sour chicken
Frozen chilli con carne
Frozen lasagne
Frozen macaroni cheese
Frozen fish pie
Frozen cottage pie
Frozen shepherd's pie
Frozen beef stew
Frozen vegetarian chilli
Frozen curry
Frozen biryani
Frozen paella
Frozen risotto
Frozen pizza baguette
Frozen garlic pizza bread
Frozen dough balls
Frozen garlic dough balls
Frozen mozzarella sticks
Frozen onion rings
Frozen scampi
Frozen breaded prawns
Frozen calamari rings
Frozen fish cakes
Frozen fish pie mix
Frozen seafood medley
Frozen salt cod
Frozen octopus
Frozen cuttlefish
Frozen lobster tails
Frozen crab claws
Frozen mussels
Frozen clams
`, { unit: 'g', subcategory: 'frozen' });

addList('snacks', `
Tortilla crisp
Chilli lime tortilla chips
Piri piri snack mix
Chakalaka snack
Roasted chickpeas
Spicy chickpeas
Wasabi nuts
Chilli peanuts
Salted peanuts in shell
Pistachios in shell
Sunflower seeds roasted
Pumpkin seeds roasted
Corn nuts
Giant corn
Maple popcorn
Vinegar popcorn
Chocolate covered pretzels
Yoghurt covered pretzels
Yoghurt covered raisins
Chocolate covered raisins
Chocolate covered nuts
Chocolate covered coffee beans
Protein bites
Energy balls
Date bites
Oat bites
Rice crispie bar
Marshmallow rice bar
Cornflake tart
Cereal treat bar
Fruit leather
Fruit winders
Fruit flakes
Fruit juice gummies
Vegan gummies
Halal gummies
Sugar free gummies
Mint candy
Breath mints
Cinnamon candy
Lemon drops
Pear drops
Acid drops
Kola cubes
Toffee popcorn
Banana chips
Plantain crisps
Cassava crisps
Sweet potato crisps
Parsnip crisps
Mixed root vegetable crisps
Lentil crisps
Hummus crisps
Pea snap crisps
Falafel crisps
Seaweed thins
Rice cracker thins
Corn cake
Multigrain rice cake
Milk chocolate buttons
White chocolate buttons
Dark chocolate buttons
Chocolate orange
Chocolate bar multipack
Fun size chocolate bars
Chocolate selection box
Biscuit barrel selection
`, { unit: 'pack', subcategory: 'snacks' });

addList('grains_pasta', `
Amaranth flour
Atta flour
Chakki atta
Wholemeal chapati flour
Gram flour fine
Pasta flour
Durum wheat semolina
Rye flakes
Spelt flakes
Barley couscous
Green wheat freekeh
Roasted buckwheat
White polenta
Yellow polenta
Blue cornmeal
Nixtamal corn
Red cornmeal
Teff flour
Letter pasta
Stelline pastina
Fideo noodles
Cabello angel hair
Capelli d'angelo
Spaghetti alla chitarra
Maccheroni
Cavatelli shells
Cencioni
Chifferi
Farfalle tricolori
Fusilli tricolori
Penne tricolori
Rigatoni tricolori
Lasagne verde
Lasagne all'uovo
Tagliatelle all'uovo
Pappardelle all'uovo
Ravioli shells
Tortellini fresh
Tortelloni fresh
Agnolotti
Cappelletti
Anolini
Pansotti
Ravioli ricotta e spinaci
Gnocchi di patate
Gnocchi di semolino
Strozzapreti romagnoli
Passatelli
Malloreddus
Fregula sarda
Ciccionedda
Corzetti
Scarpinocc
Casoncelli
Mezzelune
Schlutzkrapfen
Kasespatzle
Spatzle
Knoepfle
Nokedli
Halusky
Reibekuchen mix
Kartoffelkloesse mix
Semmelknoedel mix
`, { unit: 'g', subcategory: 'grains and pasta' });

addList('cleaning', `
Laundry pods
Laundry capsules
Wool dryer sheets
Fabric freshener spray
Ironing water
Starch spray
Colour catcher sheets
Dye trap sheets
Washing machine cleaner tablets
Washing machine limescale remover
Tumble dryer sheets
Dryer vent lint brush
Washing machine drum cleaner
Dishwasher freshener
Dishwasher deodoriser
Sink drain strainer
Drain hair catcher
Shower drain cover
Limescale prevention spray
Shower screen cleaner
Taps descaler
Kettle filter
Jug kettle descaler
Coffee machine cleaning tablets
Espresso machine cleaner
Milk frother cleaner
Bottle sterilising tablets
Bottle brush set
Food safe sanitiser spray
Chopping board cleaner
Fridge odour absorber
Cupboard dehumidifier
Moisture absorber
Silicone dehumidifier
Wardrobe freshener
Moth repellent sachets
Cedar balls
Lavender sachets
Drawer liners
Shoe deodoriser
Trainer cleaner
Suede brush
Leather conditioner
Wood scratch remover
Furniture scratch pen
Touch up paint pen
Wall filler
Silicone sealant
Grout pen
Mould resistant sealant
Window vac concentrate
Gutter cleaner
Pressure washer detergent
Decking cleaner concentrate
Patio moss killer
Path weed killer
Lawn feed
Rose feed
Tomato feed
Houseplant food
Houseplant mister
Compost
Multi purpose compost
Seed compost
Potting grit
Horticultural grit
Bark chips
Garden twine
Plant labels
Safer slug barrier
Copper tape
`, { unit: 'bottle', subcategory: 'household cleaning' });

addList('toiletries_household', `
Solid shampoo bar
Solid conditioner bar
Shampoo bar
Conditioner bar
Leave in spray
Heat protection spray
Sea salt spray
Curl cream
Edge control gel
Scalp scrub
Scalp tonic
Dandruff shampoo
Dry conditioner
Hair thickening serum
Hair growth serum
Beard trimmer oil
Safety razor
Double edge razor blades
Shaving bowl
Shaving brush
Alum block
Styptic pencil
Post shave balm
Face serum vitamin C
Retinol serum
Hyaluronic acid serum
Niacinamide serum
Salicylic acid cleanser
Glycolic toner
Azelaic acid cream
SPF 50 face fluid
SPF 30 day cream
Tinted moisturiser
BB cream
CC cream
Setting spray
Setting powder
Eyeshadow palette
Cream eyeshadow
Liquid eyeliner
Kohl pencil
Brow gel
Brow pencil
Brow pomade
False eyelashes
Eyelash glue
Eyelash curlers
Lip scrub
Lip mask
Tinted lip balm
Lip stain
Nail strengthener
Nail ridge filler
Base coat
Top coat
False nails
Nail glue
Nail wraps
Pedicure file
Foot soak
Heel balm
Exfoliating glove
Loofah
Bath sponge
Bath bomb
Bath salts
Epsom salts
Bubble bath
Foam bath
Bath oil
Baby bubble bath
Baby massage oil
Nappy rash cream
Teething gel
Teething granules
Baby vitamin drops
Baby drinking cup
Sippy cup
Baby bottle
Bottle teat
Bottle steriliser
Bottle warmer
Dummy clip
Muslin squares
Wet wipes sensitive
Water wipes
Biodegradable wipes
Feminine wash
Intimate wipes
Menstrual discs
Period pants
Reusable pads
Breast pads
Nipple cream
Pregnancy vitamins
Folic acid 400mcg
Vitamin D drops
Children's multivitamin
Children's paracetamol
Children's ibuprofen
Cough syrup
Throat lozenges
Decongestant tablets
Nasal spray
Saline nasal spray
Ear drops
Eye drops
Contact lens solution
Contact lens case
Glasses cleaning cloth
Hearing aid batteries
Thermometer
Digital thermometer
First aid scissors
Tick remover
Anti sickness bands
Motion sickness tablets
Travel sickness tablets
Diarrhoea relief tablets
Laxative tablets
Antacid tablets
Antacid liquid
Probiotic drink
Fibre supplement
Magnesium oil
Arnica cream
Tea tree oil
Lavender oil
Peppermint oil
Essential oil diffuser
Wax melts
Room mist
Linen spray
Potpourri
Incense sticks
Matches long
Tea light candles
Led tea lights
`, { unit: 'pack', subcategory: 'toiletries and household' });

addList('international', `
Fesenjan paste
Ghormeh sabzi mix
Tahdig mix
Doogh powder
Sumac berries
Barberry dried
Persian lime dried
Loomi
Saffron threads
Saffron powder
Baharat Lebanese
Kibbeh bulgur fine
Freekeh green
Mloukhieh
Molokhia leaves
Mulukhiyah dried
Bamya dried
Kishk powder
Mast-o-khiar mix
Falafel dry mix
Foul mudammas canned
Tahini hulled
Tahini unhulled
Halva plain
Halva chocolate
Turkish delight pistachio
Baklava pistachio
Kunafa shredded pastry
Kadaif pastry
Orange blossom syrup
Rose petal jam
Fig jam
Quince jam
Pomegranate paste
Narsharab sauce
Adjika
Tkemali sauce
Satsebeli sauce
Svan salt
Khmeli suneli
Utskho suneli
Blue fenugreek
Marigold petals dried
Georgian bay leaf
Churchkhela
Lavash
Matnakash
Ossetian pie
Khachapuri cheese mix
Sulguni cheese
Imeruli cheese
Tulsi dried
Ashwagandha powder
Moringa powder
Maca root powder
Lucuma fruit powder
Yacon syrup
Camu camu pulp
Acerola powder
Baobab powder
Mankai duckweed
Spirulina powder
Chlorella powder
Wheatgrass powder
Barley grass powder
Acai powder
Goji berry dried
Schisandra berry
Wolfberry
Cordyceps powder
Reishi mushroom powder
Chaga powder
Lion's mane powder
Tremella mushroom
Snow fungus
Hashima
Ginseng root
Red ginseng extract
Dong quai
Astragalus root
Goji leaf
Chrysanthemum tea
Osmanthus tea
Luo han guo
Monk fruit sweetener
Stevia leaf powder
Yacon powder
Konjac flour
Konjac knot
Shirataki rice
Oat konjac rice
Kelp noodles
Seaweed salad mix
Sushi ginger sushi
Pickled radish danmuji
Pickled mustard greens
Suan cai
Tianjin preserved vegetable
Mei cai
Preserved mustard tuber
Sichuan preserved vegetable
Ya cai
Zha cai
Fermented tofu
Chou doufu sauce
Shrimp roe
Tobiko
Masago
Flying fish roe
Salmon roe
Lumpfish roe
Cod roe
Tarako
Mentaiko
Uni paste
Sea urchin roe
Ikura
Kazunoko
Salted duck egg
Century egg
Quail egg canned
`, { unit: 'pack', subcategory: 'speciality ingredients' });

// ---------------------------------------------------------------------------------------------
// Alias metadata (regional terminology, spelling variants, abbreviations)
// ---------------------------------------------------------------------------------------------

const REGIONAL_ALIASES: Array<[string, string[]]> = [
  ['Aubergine', ['eggplant', 'brinjal', 'baingan', 'melanzana', 'berenjena']],
  ['Courgette', ['zucchini', 'courgettes', 'zucchinis']],
  ['Coriander', ['cilantro', 'fresh coriander', 'chinese parsley', 'dhania']],
  ['Coriander seeds', ['coriander seed', 'dhania seeds']],
  ['Rocket', ['arugula', 'roquette', 'rucola']],
  ['Spring onion', ['scallion', 'green onion', 'salad onion', 'eschallot', 'syboe']],
  ['Chickpea', ['garbanzo bean', 'garbanzo', 'chana', 'kabuli chana']],
  ['Beef mince', ['ground beef', 'minced beef', 'hamburger meat', 'beef mince']],
  ['Pork mince', ['ground pork', 'minced pork']],
  ['Lamb mince', ['ground lamb', 'minced lamb']],
  ['Turkey mince', ['ground turkey', 'minced turkey']],
  ['Chicken mince', ['ground chicken', 'minced chicken']],
  ['Prawn', ['shrimp', 'prawns', 'shrimps']],
  ['King prawn', ['king shrimp', 'jumbo shrimp', 'tiger shrimp']],
  ['Icing sugar', ['powdered sugar', 'confectioners sugar', 'confectioner sugar']],
  ['Bicarbonate of soda', ['baking soda', 'bicarb', 'bicarb of soda', 'sodium bicarbonate']],
  ['Plain flour', ['all-purpose flour', 'all purpose flour', 'ap flour']],
  ['Self raising flour', ['self-rising flour', 'self rising flour']],
  ['Wholemeal flour', ['whole wheat flour', 'wholewheat flour', 'whole-grain flour']],
  ['Wholemeal bread', ['whole wheat bread', 'wholewheat bread', 'brown bread']],
  ['Cornflour', ['cornstarch', 'corn starch']],
  ['Double cream', ['heavy cream', 'heavy whipping cream', 'thick cream']],
  ['Single cream', ['light cream', 'table cream', 'pouring cream']],
  ['Yoghurt', ['yogurt', 'yoghurt', 'yogourt']],
  ['Greek yoghurt', ['greek yogurt', 'strained yogurt', 'labneh style yogurt']],
  ['Creme fraiche', ['crème fraîche', 'creme fresh', 'creme fraiche']],
  ['Swede', ['rutabaga', 'swedish turnip', 'yellow turnip']],
  ['Celeriac', ['celery root', 'knob celery']],
  ['Mangetout', ['snow pea', 'snow peas', 'mange tout']],
  ['Pak choi', ['bok choy', 'pak choy', 'pak-choi', 'pok choi']],
  ['Chilli', ['chili', 'chile', 'chillies', 'chillis']],
  ['Red bell pepper', ['red capsicum', 'red sweet pepper', 'red pepper']],
  ['Yellow bell pepper', ['yellow capsicum', 'yellow sweet pepper']],
  ['Green bell pepper', ['green capsicum', 'green sweet pepper', 'green pepper']],
  ['Orange bell pepper', ['orange capsicum', 'orange sweet pepper']],
  ['Peppercorn', ['peppercorns', 'black pepper corns']],
  ['Ground black pepper', ['black pepper', 'ground pepper', 'pepper']],
  ['Ground cumin', ['jeera powder', 'cumin powder']],
  ['Cumin seeds', ['jeera', 'whole cumin', 'cumin seed']],
  ['Ground coriander', ['coriander powder', 'dhania powder']],
  ['Ground turmeric', ['turmeric powder', 'haldi']],
  ['Ground ginger', ['ginger powder', 'saunth']],
  ['Ground cinnamon', ['cinnamon powder']],
  ['Ground cardamom', ['cardamom powder', 'elaichi powder']],
  ['Ground cloves', ['clove powder']],
  ['Ground nutmeg', ['nutmeg powder', 'grated nutmeg']],
  ['Ground paprika', ['paprika powder', 'sweet paprika powder']],
  ['Ground cayenne', ['cayenne pepper', 'cayenne powder']],
  ['Ground allspice', ['allspice powder', 'pimento']],
  ['Corn tortilla', ['masa tortilla', 'maize tortilla']],
  ['Spring roll wrapper', ['spring roll pastry', 'spring roll sheet']],
  ['Coriander', ['coriander leaves', 'coriander herb']],
  ['Capsicum', ['bell pepper', 'sweet pepper']],
  ['Sultanas', ['golden raisins', 'white raisins']],
  ['Raisins', ['raisin', 'dried grapes']],
  ['Currants', ['dried currants', 'zante currants']],
  ['Groundnut oil', ['peanut oil', 'arachis oil']],
  ['Rapeseed oil', ['canola oil']],
  ['Courgette', ['zuke']],
  ['Barbecue sauce', ['bbq sauce', 'barbeque sauce']],
  ['Ketchup', ['tomato sauce', 'catsup']],
  ['Mayonnaise', ['mayo']],
  ['Extra virgin olive oil', ['evoo', 'extra-virgin olive oil']],
  ['Balsamic vinegar', ['balsamic']],
  ['Dijon mustard', ['dijon']],
  ['Canned chopped tomatoes', ['tinned tomatoes', 'canned tomatoes', 'chopped tomatoes tin']],
  ['Canned chickpeas', ['tinned chickpeas', 'chickpeas tin']],
  ['Canned tuna', ['tinned tuna', 'tuna tin']],
  ['Canned sweetcorn', ['tinned sweetcorn', 'sweetcorn tin']],
  ['Canned coconut milk', ['tinned coconut milk', 'coconut milk tin']],
  ['Canned baked beans', ['tinned beans', 'baked beans tin']],
  ['Baked beans', ['baked bean', 'beans on toast']],
  ['Flaked almond', ['sliced almonds', 'almond flakes']],
  ['Ground almond', ['almond meal', 'almond flour']],
  ['Aluminium foil', ['aluminum foil', 'tin foil', 'foil']],
  ['Cling film', ['plastic wrap', 'cling wrap', 'saran wrap', 'food wrap']],
  ['Baking paper', ['parchment paper', 'baking parchment', 'greaseproof paper']],
  ['Kitchen roll', ['paper towel', 'paper towels', 'kitchen towel']],
  ['Toilet roll', ['toilet paper', 'loo roll', 'bath tissue']],
  ['Washing-up liquid', ['dish soap', 'dishwashing liquid', 'washing up liquid', 'fairy liquid']],
  ['Dishwasher tablet', ['dishwasher tablets', 'dishwasher pod', 'dishwasher pods']],
  ['Rubbish bin', ['trash can', 'waste bin', 'garbage bin']],
  ['Bin bags', ['trash bags', 'garbage bags', 'rubbish bags']],
  ['Nappy', ['diaper', 'nappies', 'diapers']],
  ['Pacifier', ['dummy', 'soother', 'dummies']],
  ['Cotton buds', ['cotton swabs', 'q tips', 'cotton tips']],
  ['Plaster', ['band-aid', 'adhesive bandage', 'sticking plaster']],
  ['Paracetamol', ['acetaminophen', 'tylenol', 'panadol']],
  ['Ibuprofen', ['advil', 'nurofen', 'brufen']],
  ['Takeaway container', ['takeout container', 'takeaway box']],
  ['Zucchini noodles', ['courgetti', 'zoodles']],
  ['Groundnut oil', ['groundnut']],
  ['Plain flour', ['flour']],
  ['Caster sugar', ['superfine sugar', 'castor sugar']],
  ['Golden syrup', ['corn syrup alternative']],
  ['Soya milk', ['soy milk', 'soymilk', 'soya drink']],
  ['Oat milk', ['oat drink', 'oatly style oat milk']],
  ['Almond milk', ['almond drink']],
  ['Coconut yoghurt', ['coconut yogurt']],
  ['Soya yoghurt', ['soy yogurt']],
  ['Vegan sausage', ['vegetarian sausage', 'meat free sausage']],
  ['Vegan mince', ['meat free mince', 'meatless mince', 'veggie mince']],
  ['Vegan burger', ['veggie burger', 'plant burger']],
  ['Tofu', ['bean curd']],
  ['Tempeh', ['tempe']],
  ['Pak choi', ['chinese cabbage small']],
  ['Chinese five spice', ['five spice', 'five-spice']],
  ['Sriracha', ['sriracha sauce']],
  ['Tabasco', ['tabasco sauce']],
  ['Worcestershire sauce', ['worcester sauce', 'worcestershire']],
  ['Fish sauce', ['nam pla', 'nuoc mam']],
  ['Soy sauce', ['soya sauce', 'shoyu sauce']],
  ['Tamari', ['tamari soy sauce', 'gluten free soy sauce']],
  ['Tahini', ['sesame paste', 'tahina']],
  ['Harissa', ['harissa paste']],
  ['Za\'atar', ['zaatar', 'za atar']],
  ['Sumac', ['sumach']],
  ['Pomegranate molasses', ['pomegranate syrup']],
  ['Masa harina', ['corn masa flour', 'masa flour']],
  ['Achiote paste', ['annatto paste']],
  ['Gochujang', ['korean chilli paste', 'gochujang paste']],
  ['Kimchi', ['kim chee']],
  ['Nori sheets', ['nori', 'seaweed sheets']],
  ['Kombu', ['kelp']],
  ['Wakame seaweed', ['wakame']],
  ['Miso paste', ['miso']],
  ['Dashi stock powder', ['dashi', 'dashi powder']],
  ['Wasabi paste', ['wasabi']],
  ['Panko breadcrumb', ['panko', 'panko breadcrumbs']],
  ['Palm sugar', ['coconut sugar', 'gula melaka']],
  ['Jaggery', ['gur', 'jaggery block']],
  ['Ghee', ['clarified butter', 'desi ghee']],
  ['Papadum', ['poppadom', 'papad', 'pappadum']],
  ['Sauerkraut', ['fermented cabbage', 'sour cabbage']],
  ['Ajvar', ['ajvar relish']],
  ['Borscht mix', ['borsch mix', 'bortsch mix']],
  ['Polish mustard', ['sarepska']],
  ['Tomato passata', ['passata', 'sieved tomatoes']],
  ['Chopped tomatoes', ['canned chopped tomatoes', 'tinned chopped tomatoes']],
  ['Coconut milk', ['coconut milk tin']],
  ['Hemp seed', ['hemp hearts', 'hulled hemp seeds']],
  ['Flaxseed', ['linseed', 'linseeds']],
  ['Pumpkin seed', ['pepitas', 'pumpkin seeds']],
  ['Cashew', ['cashew nut', 'cashews']],
  ['Almond', ['almond nut', 'almonds']],
  ['Peanut', ['groundnut', 'monkey nut']],
  ['Pine nut', ['pine kernels', 'pinoli']],
  ['Bicarbonate of soda', ['bicarb soda']],
  ['Vanilla extract', ['vanilla essence', 'vanilla flavouring']],
  ['Dark chocolate', ['plain chocolate', 'cooking chocolate dark']],
  ['Milk chocolate', ['cooking chocolate milk']],
  ['Cocoa powder', ['cocoa', 'unsweetened cocoa']],
  ['Porridge oats', ['oatmeal', 'rolled oats']],
  ['Granola', ['toasted muesli']],
  ['Marmalade', ['orange jam']],
  ['Biscuit', ['cookie', 'cookies']],
  ['Crisps', ['potato chips', 'chips']],
  ['Aubergine', ['egg plant']],
  ['Courgette', ['zucchini squash']],
  ['Swiss chard', ['chard', 'silverbeet', 'silver beet']],
  ['Beetroot', ['beet', 'red beet']],
  ['Chickpea flour', ['gram flour', 'besan flour']],
  ['Soya bean', ['soybean', 'soy bean']],
  ['Edamame', ['edamame beans', 'soybeans in pod']],
  ['Spring onion', ['green shallot']],
  ['Dried oregano', ['oregano dried']],
  ['Dried thyme', ['thyme dried']],
  ['Dried rosemary', ['rosemary dried']],
  ['Dried basil', ['basil dried']],
  ['Dried parsley', ['parsley dried']],
  ['Dried dill', ['dill dried']],
  ['Dried mint', ['mint dried']],
  ['Crayfish', ['crawfish', 'crawdad', 'ecrevisse']],
  ['Chamomile tea', ['camomile tea']],
  ['Chaource', ['chource']],
  ['Gruyere', ['gryere']],
  ['Tome des Bauges', ['tome de bauges']],
  ['Pretzel', ['bretzel', 'brezel']],
  ['Trofie', ['troffie']],
  ['Pansotti', ['pansoti']],
  ['Lupin bean', ['lupini bean', 'lupini']],
  ['Soba noodles', ['soba']],
];

// ---------------------------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------------------------

const POPULARITY_OVERRIDES: Record<string, number> = {
  tomato: 86,
  'cherry tomato': 78,
  'tomato paste': 76,
  'tomato puree': 74,
  'tomato ketchup': 78,
  'tomato sauce': 72,
  'canned chopped tomatoes': 76,
  'olive oil': 86,
  'extra virgin olive oil': 84,
  'chicken breast': 84,
  'chicken thigh': 74,
  'beef mince': 78,
  milk: 88,
  egg: 86,
  bread: 84,
  butter: 80,
  cheese: 80,
  yoghurt: 76,
  banana: 80,
  apple: 78,
  potato: 78,
  onion: 78,
  pasta: 78,
  rice: 76,
  carrot: 72,
  garlic: 72,
  lemon: 70,
  'toilet roll': 80,
  'kitchen roll': 70,
  'washing-up liquid': 72,
  'frozen peas': 68,
  'baked beans': 68,
};

function defaultPopularity(name: string, category: GroceryCategory): number {
  const normalized = normalizeTerm(name);
  const override = POPULARITY_OVERRIDES[normalized];
  if (override !== undefined) return override;
  const staples = [
    'milk', 'bread', 'egg', 'butter', 'cheese', 'chicken breast', 'banana', 'apple', 'tomato',
    'onion', 'potato', 'pasta', 'rice', 'olive oil', 'coffee', 'tea', 'sugar', 'flour',
    'salt', 'pasta sauce', 'beans', 'yoghurt', 'cereal', 'orange juice', 'lettuce', 'cucumber',
    'mince', 'prawn', 'salmon', 'toilet roll', 'washing-up liquid', 'kitchen roll', 'baked beans',
    'soup', 'frozen peas', 'peas', 'carrot', 'garlic', 'lemon', 'mayonnaise', 'ketchup',
  ];
  if (staples.some((staple) => normalized === staple || normalized.includes(staple))) return 70;
  const base = category === 'produce' ? 40
    : category === 'meat_poultry' || category === 'seafood' ? 36
    : category === 'dairy_eggs' || category === 'bakery' ? 42
    : category === 'cleaning' || category === 'toiletries_household' || category === 'kitchen_consumables' ? 28
    : category === 'international' ? 24
    : 34;
  const jitter = (hashString(normalized) % 13) - 6;
  return Math.max(5, Math.min(95, base + jitter));
}

function chooseAisle(category: GroceryCategory, name: string, explicit?: Aisle): Aisle {
  if (explicit) return explicit;
  const normalized = normalizeTerm(name);
  if (category === 'international') {
    if (/sauce|paste|oil|vinegar|spice|seasoning|flour|rice|noodle|salt|sugar|stock|bouillon|chutney|pickle|jam|syrup|honey|molasses|tahini|harissa|za.?atar/.test(normalized)) {
      return 'Cupboard';
    }
    if (/frozen/.test(normalized)) return 'Frozen';
    if (/cheese|yoghurt|milk|butter/.test(normalized)) return 'Dairy';
    return 'Cupboard';
  }
  if (category === 'plant_based') {
    if (/ice cream|frozen/.test(normalized)) return 'Frozen';
    if (/milk|cream|yoghurt|butter|cheese|cheddar|mozzarella|feta|halloumi/.test(normalized)) return 'Dairy';
    if (/sausage|burger|mince|meatball|steak|chicken|prawn|fish|nugget|kebab|pulled/.test(normalized)) return 'Frozen';
    return 'Cupboard';
  }
  if (category === 'canned') {
    if (/coconut milk|passata|tomato puree|tomato paste/.test(normalized)) return 'Cupboard';
    return 'Cupboard';
  }
  return DEFAULT_AISLE[category];
}

function chooseUnit(category: GroceryCategory, name: string, explicit?: ShoppingUnit): ShoppingUnit {
  if (explicit) return explicit;
  const normalized = normalizeTerm(name);
  if (/^(canned|tinned) /.test(normalized)) return 'can';
  if (/^(frozen) /.test(normalized)) return 'g';
  if (/bottle|wine|beer|cider|sauce|oil|vinegar|juice|squash|cordial|water|lemonade|cola|drink|milk alternative/.test(normalized)
      && !/coconut milk|tin|powder|chocolate/.test(normalized)) {
    return category === 'drinks' || category === 'oils_sauces' ? 'bottle' : 'bottle';
  }
  if (/loaf|baguette|ciabatta|sourdough/.test(normalized)) return 'loaf';
  if (/bunch/.test(normalized)) return 'bunch';
  if (/packet|crisps|biscuit|chocolate bar/.test(normalized)) return 'pack';
  if (/dozen/.test(normalized)) return 'dozen';
  if (/roll(?!s)/.test(normalized) && category === 'bakery') return 'piece';
  return DEFAULT_UNIT[category];
}

function toPlural(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return trimmed;
  const words = trimmed.split(' ');
  const last = words[words.length - 1]!;
  // Keep explicit plurals and mass nouns unchanged.
  if (['rice', 'milk', 'water', 'oil', 'salt', 'flour', 'sugar', 'cheese', 'bread', 'pasta',
    'spinach', 'kale', 'broccoli', 'cauliflower', 'garlic', 'ginger', 'butter', 'cream',
    'yoghurt', 'yogurt', 'honey', 'chocolate', 'coffee', 'tea', 'fish', 'chicken', 'beef',
    'pork', 'lamb', 'turkey', 'duck', 'mince', 'bacon', 'ham', 'tofu', 'tempeh', 'ghee',
    'sauce', 'paste', 'stock', 'juice', 'squash', 'cordial', 'vinegar', 'mustard', 'mayonnaise',
    'ketchup', 'tahini', 'pesto', 'seeds', 'beans', 'peas', 'oats', 'flakes', 'crisps', 'chips',
    'noodles', 'spaghetti', 'linguine', 'fettuccine', 'tagliatelle', 'penne', 'fusilli', 'orzo',
    'quinoa', 'couscous', 'bulgur', 'polenta', 'grits', 'hummus', 'tzatziki', 'guacamole',
    'salsa', 'pasta', 'lasagne', 'gnocchi', 'cereal', 'granola', 'muesli', 'porridge',
  ].includes(last.toLowerCase())) return trimmed;
  const lastWord = last.toLowerCase();
  if (lastWord.endsWith('s') && !lastWord.endsWith('ss')) return trimmed;
  words[words.length - 1] = pluralizeTerm(last);
  return words.join(' ');
}

function toSingular(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return trimmed;
  const words = trimmed.split(' ');
  const last = words[words.length - 1]!;
  const lower = last.toLowerCase();
  if (!lower.endsWith('s') || lower.endsWith('ss') || lower.endsWith('us') || lower.endsWith('is')) {
    return trimmed;
  }
  words[words.length - 1] = singularizeTerm(last);
  return words.join(' ');
}

function findSeedByName(name: string): RawSeedItem | undefined {
  const normalized = normalizeTerm(name);
  return rawItems.find((item) => normalizeTerm(item.name) === normalized);
}

let builtCatalogue: GroceryItem[] | null = null;
let duplicateSourceNames: string[] = [];

function buildCatalogueInternal(): GroceryItem[] {
  const byNormalized = new Map<string, GroceryItem>();
  const usedIds = new Set<string>();
  const duplicates: string[] = [];
  const seenSingular = new Map<string, GroceryItem>();
  const aliasGroups = new Map<string, string[]>();
  const aliasGroupsByNormalized = new Map<string, string[]>();
  for (const [canonical, aliases] of REGIONAL_ALIASES) {
    const existing = aliasGroups.get(canonical) ?? [];
    aliasGroups.set(canonical, [...existing, ...aliases]);
  }
  for (const [canonical, aliases] of aliasGroups) {
    const key = normalizeTerm(canonical);
    const existing = aliasGroupsByNormalized.get(key) ?? [];
    aliasGroupsByNormalized.set(key, [...existing, ...aliases]);
  }

  for (const seed of rawItems) {
    const normalized = normalizeTerm(seed.name);
    if (!normalized) continue;
    if (byNormalized.has(normalized)) {
      duplicates.push(seed.name);
      continue;
    }
    // Plural-only duplicates across categories (e.g. "Pretzel" and "Pretzels") fold to one
    // canonical item; the plural becomes alias metadata on the surviving item.
    const parts = normalized.split(' ');
    const foldedLast = singularizeTerm(parts[parts.length - 1] ?? '');
    parts[parts.length - 1] = foldedLast;
    const folded = parts.join(' ');
    if (seenSingular.has(folded)) {
      const primary = seenSingular.get(folded)!;
      const pluralAlias = normalized;
      if (!primary.aliases.includes(pluralAlias)) primary.aliases = [...primary.aliases, pluralAlias].sort();
      duplicates.push(seed.name);
      continue;
    }

    const aliasSet = new Set<string>();
    for (const alias of seed.aliases ?? []) {
      const cleanAlias = normalizeTerm(alias);
      if (cleanAlias && cleanAlias !== normalized) aliasSet.add(cleanAlias);
    }
    const explicitAliases = [
      ...(aliasGroups.get(seed.name) ?? []),
      ...(aliasGroupsByNormalized.get(normalized) ?? []),
    ];
    for (const alias of explicitAliases) {
      const cleanAlias = normalizeTerm(alias);
      if (cleanAlias && cleanAlias !== normalized) aliasSet.add(cleanAlias);
    }

    const singular = toSingular(seed.name);
    const plural = toPlural(seed.name);
    if (normalizeTerm(singular) !== normalized) aliasSet.add(normalizeTerm(singular));
    if (normalizeTerm(plural) !== normalized) aliasSet.add(normalizeTerm(plural));

    let id = `grocery:${slugifyTerm(normalized)}`;
    if (usedIds.has(id)) id = `grocery:${slugifyTerm(normalized)}-${stableHash(normalized)}`;
    usedIds.add(id);

    const item: GroceryItem = {
      id,
      name: seed.name,
      normalized,
      aliases: [...aliasSet].sort(),
      singular,
      plural,
      regionalVariants: [...new Set(explicitAliases.map(normalizeTerm).filter(Boolean))].sort(),
      abbreviations: [...aliasSet].filter((alias) => /^[a-z]{2,5}$/.test(alias) && !normalized.includes(alias)).sort(),
      category: seed.category,
      ...(seed.subcategory ? { subcategory: seed.subcategory } : {}),
      ...(seed.cuisine ? { cuisine: seed.cuisine } : {}),
      aisle: chooseAisle(seed.category, seed.name, seed.aisle),
      defaultUnit: chooseUnit(seed.category, seed.name, seed.unit),
      popularity: POPULARITY_OVERRIDES[normalized]
        ?? seed.popularity
        ?? defaultPopularity(seed.name, seed.category),
    };
    byNormalized.set(normalized, item);
    if (!seenSingular.has(folded)) seenSingular.set(folded, item);
  }

  // Attach curated aliases that point at item names not present in the source (e.g. a plural
  // alias that maps onto a canonical singular). Aliases stay metadata and never add items.
  duplicateSourceNames = duplicates;
  return [...byNormalized.values()];
}

/** Returns the cached, deterministically built catalogue. */
export function getBundledCatalogue(): GroceryItem[] {
  if (!builtCatalogue) builtCatalogue = buildCatalogueInternal();
  return builtCatalogue;
}

/** Returns duplicate source names skipped during the last build (used by validation tests). */
export function getSkippedSourceDuplicates(): string[] {
  if (!builtCatalogue) builtCatalogue = buildCatalogueInternal();
  return [...duplicateSourceNames];
}

/** Exposed for the generator/validator script without mutating the bundled result. */
export function buildCatalogueFromSource(): {
  items: GroceryItem[];
  duplicates: string[];
} {
  builtCatalogue = null;
  builtCatalogue = buildCatalogueInternal();
  return { items: builtCatalogue, duplicates: [...duplicateSourceNames] };
}

export function findSeedByNameForTests(name: string): RawSeedItem | undefined {
  return findSeedByName(name);
}
