export type CharacterKind = 'white' | 'brown' | 'pink' | 'penguin' | 'bear';

// 开局可选的角色，按这个顺序排。swatch 是选角色卡片上那排小色块（这个角色身上的几种颜色）
export const CHARACTERS: ReadonlyArray<{
  kind: CharacterKind;
  name: string;
  swatch: readonly number[];
}> = [
  { kind: 'white', name: '白鹈鹕', swatch: [0xfbfaf6, 0xf2a23a, 0x3d3f49] },
  { kind: 'brown', name: '褐鹈鹕', swatch: [0x8a8478, 0x6a3f2c, 0xf2e2a8] },
  { kind: 'pink', name: '粉背鹈鹕', swatch: [0xf3e7e4, 0xecc4c4, 0xf2c870] },
  { kind: 'penguin', name: '企鹅', swatch: [0x23262e, 0xf7f6f2, 0xf2a23a] },
  { kind: 'bear', name: '白熊', swatch: [0xf6f3ea, 0xe6e1d4, 0x2b2d33] },
];
