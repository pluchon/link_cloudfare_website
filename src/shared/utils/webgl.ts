/**
 * Detect whether the current browser environment supports WebGL2.
 * Shared by /door/ and 3D WebGL games.
 */
export function supportsWebGL2(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2'));
  } catch {
    return false;
  }
}
