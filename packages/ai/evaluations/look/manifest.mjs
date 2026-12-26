import { lookAnswer } from '../../../../supabase/functions/_shared/look-handler.mjs';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function requiredText(value, where, field, max) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${where}: ${field} must be a non-empty string.`);
  }
  if (value.length > max) throw new Error(`${where}: ${field} is too long.`);
  return value;
}

// Validates the label manifest used for the 100-photo acceptance run. Every row records the
// photo, the recipe step it was cooked for, the independently agreed verdict and who labelled it.
export function validateLookManifest(input) {
  const photos = Array.isArray(input) ? input : input?.photos;
  if (!Array.isArray(photos)) throw new Error('Supply a manifest object with a photos array.');
  if (photos.length !== 100) throw new Error(`Supply 100 labelled photos; found ${photos.length}.`);
  const ids = new Set();
  return photos.map((row, index) => {
    const where = `Photo ${index + 1}`;
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error(`${where}: expected an object.`);
    const id = requiredText(row.id, where, 'id', 200).trim();
    if (ids.has(id)) throw new Error(`${where}: duplicate id ${id}.`);
    ids.add(id);
    const photo = requiredText(row.photo, where, 'photo', 500).trim();
    if (!/\.jpe?g$/i.test(photo)) throw new Error(`${where}: photo must be a JPEG path.`);
    if (photo.startsWith('/') || photo.split(/[\\/]/).includes('..')) {
      throw new Error(`${where}: photo must be a relative path inside the manifest folder.`);
    }
    if (typeof row.versionId !== 'string' || !uuidPattern.test(row.versionId)) {
      throw new Error(`${where}: versionId must be a UUID.`);
    }
    const stepId = requiredText(row.stepId, where, 'stepId', 200);
    const step = requiredText(row.step, where, 'step', 5000);
    if (lookAnswer(row.verdict).verdict !== row.verdict) {
      throw new Error(`${where}: verdict is not a Look verdict.`);
    }
    if (typeof row.interpretable !== 'boolean') {
      throw new Error(`${where}: interpretable must be true or false.`);
    }
    const labelledBy = requiredText(row.labelledBy, where, 'labelledBy', 200);
    if (typeof row.labelledAt !== 'string' || !datePattern.test(row.labelledAt) || Number.isNaN(Date.parse(row.labelledAt))) {
      throw new Error(`${where}: labelledAt must be a YYYY-MM-DD date.`);
    }
    const clean = {
      id,
      photo,
      versionId: row.versionId,
      stepId,
      step,
      verdict: row.verdict,
      interpretable: row.interpretable,
      labelledBy,
      labelledAt: row.labelledAt,
    };
    if (row.notes !== undefined) clean.notes = requiredText(row.notes, where, 'notes', 2000);
    return clean;
  });
}
