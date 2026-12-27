import {
  cleanImportPhoto,
  cleanImportPhotoBytes,
  isHouseholdPhotoKey,
  PhotoMetadataError,
  readStoredImportPhoto,
} from './photo.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`);
  }
}

function b64(bytes: number[]): string {
  return btoa(String.fromCharCode(...bytes));
}

function bytesOf(base64: string): number[] {
  return [...atob(base64)].map((character) => character.charCodeAt(0));
}

// Minimal JPEG with an APP1 EXIF/GPS segment, an APP0 JFIF segment and an SOS scan.
const jpegWithMetadata = [
  0xff, 0xd8, // SOI
  0xff, 0xe0, 0x00, 0x06, 0x4a, 0x46, 0x49, 0x46, // APP0
  0xff, 0xe1, 0x00, 0x10, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
  0x1a, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, // APP1 EXIF (GPS would live here)
  0xff, 0xfe, 0x00, 0x07, 0x68, 0x65, 0x6c, 0x6c, 0x6f, // COM comment "hello"
  0xff, 0xda, 0x00, 0x02, 0x0c, // SOS with 0x0c scan byte (identical to C11 tests)
  0xff, 0xd9, // EOI
];

Deno.test('import photos drop metadata segments while keeping the JPEG scan data', () => {
  const cleaned = cleanImportPhoto(b64(jpegWithMetadata), 'image/jpeg');
  const bytes = bytesOf(cleaned);
  assertEquals(bytes[0], 0xff, 'SOI first byte');
  assertEquals(bytes[1], 0xd8, 'SOI second byte');
  assert(!bytes.includes(0xe1), 'APP1 EXIF segment should be removed');
  assert(!bytes.includes(0xfe), 'comment segment should be removed');
  assert(bytes.includes(0xda), 'SOS scan marker should remain');
  assert(bytes.includes(0x0c), 'scan data should remain');
  assertEquals(bytes[bytes.length - 2], 0xff, 'EOI first byte');
  assertEquals(bytes[bytes.length - 1], 0xd9, 'EOI second byte');
});

Deno.test('non-JPEG and unreadable photos are refused before going to the provider', () => {
  for (const [base64, mediaType] of [
    [b64(jpegWithMetadata), 'image/png'],
    [b64(jpegWithMetadata), 'image/heic'],
    ['', 'image/jpeg'],
    [btoa('not a jpeg'), 'image/jpeg'],
  ] as const) {
    let failed = false;
    try {
      cleanImportPhoto(base64, mediaType);
    } catch (error) {
      failed = error instanceof PhotoMetadataError;
      if (!failed) throw error;
    }
    assert(failed, `${mediaType} should be refused`);
  }
});

Deno.test('cleaning is stable when the already-clean JPEG is sent again', () => {
  const first = cleanImportPhoto(b64(jpegWithMetadata), 'image/jpeg');
  const second = cleanImportPhoto(first, 'image/jpeg');
  assertEquals(second, first, 'cleaned bytes should be idempotent');
  assertEquals(cleanImportPhotoBytes(Uint8Array.from(jpegWithMetadata)), first,
    'byte cleaning matches base64 cleaning');
});

Deno.test('stored household photos are fetched by scoped key and re-cleaned', async () => {
  const household = '11111111-1111-4111-8111-111111111111';
  const upload = '22222222-2222-4222-8222-222222222222';
  const key = household + '/' + upload + '.jpg';
  const requested: string[] = [];
  const cleaned = await readStoredImportPhoto(async (path) => {
    requested.push(path);
    return { data: Uint8Array.from(jpegWithMetadata), error: null };
  }, household, key);
  assertEquals(requested, [key], 'download uses the stored object key');
  assertEquals(cleaned, cleanImportPhoto(b64(jpegWithMetadata), 'image/jpeg'),
    'stored photo produces the same sanitized provider bytes');

  const blobCleaned = await readStoredImportPhoto(async () => ({
    data: new Blob([Uint8Array.from(jpegWithMetadata)]), error: null,
  }), household, key);
  assertEquals(blobCleaned, cleaned, 'Blob downloads are supported');

  for (const [requestedHousehold, requestedKey] of [
    [household, upload + '/' + upload + '.jpg'],
    [household, '33333333-3333-4333-8333-333333333333/' + upload + '.jpg'],
    ['not-a-uuid', key],
  ] as const) {
    let failed = false;
    try {
      await readStoredImportPhoto(async () => {
        throw new Error('download must not run for a rejected key');
      }, requestedHousehold, requestedKey);
    } catch (error) {
      failed = error instanceof PhotoMetadataError;
      if (!failed) throw error;
    }
    assert(failed, 'foreign or malformed photo keys are refused');
  }

  let missing = false;
  try {
    await readStoredImportPhoto(async () => ({ data: null, error: new Error('missing') }), household, key);
  } catch (error) {
    missing = error instanceof PhotoMetadataError;
  }
  assert(missing, 'missing stored objects map to photo metadata errors');
});

Deno.test('household photo keys are scoped to one UUID household and one JPEG upload', () => {
  const household = '11111111-1111-4111-8111-111111111111';
  const other = '33333333-3333-4333-8333-333333333333';
  const upload = '22222222-2222-4222-8222-222222222222';
  assert(isHouseholdPhotoKey(household, household + '/' + upload + '.jpg'), 'scoped key accepted');
  assert(isHouseholdPhotoKey(household.toUpperCase(), household + '/' + upload + '.jpg'), 'UUID case is normalised');
  assert(!isHouseholdPhotoKey(household, other + '/' + upload + '.jpg'), 'foreign household prefix rejected');
  assert(!isHouseholdPhotoKey(household, household + '/' + upload + '.png'), 'non-JPEG suffix rejected');
  assert(!isHouseholdPhotoKey(household, household + '/../' + upload + '.jpg'), 'traversal rejected');
  assert(!isHouseholdPhotoKey('not-a-uuid', household + '/' + upload + '.jpg'), 'invalid household rejected');
  assert(!isHouseholdPhotoKey(household, household + '/' + upload), 'missing UUID upload rejected');
});
