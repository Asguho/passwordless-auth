export function getFirstOrNull<T>(arr: readonly T[]): T | null {
  return arr[0] ?? null;
}
export function getFirstOrThrow<T>(arr: readonly T[]): T {
  const first = getFirstOrNull(arr);
  if (first === null) {
    throw new Error("Array is empty");
  }
  return first;
}
