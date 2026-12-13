// Converts between plain objects and the typed values of the Firestore REST API.
const encodeValue = (value) => {
  if (value === null) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (Number.isInteger(value)) return { integerValue: String(value) };
  if (typeof value === 'number') return { doubleValue: value };
  throw new TypeError(`Unsupported Firestore value type: ${typeof value}`);
};

const decodeValue = (value) => {
  if ('integerValue' in value) return Number(value.integerValue);
  if ('nullValue' in value) return null;
  return Object.values(value)[0];
};

const mapEntries = (object, convert) =>
  Object.fromEntries(Object.entries(object).map(([key, value]) => [key, convert(value)]));

export const encodeFields = (data) => mapEntries(data, encodeValue);

export const decodeDocument = (document) => ({
  id: document.name.split('/').pop(),
  ...mapEntries(document.fields ?? {}, decodeValue),
});
