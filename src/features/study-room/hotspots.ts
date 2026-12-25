import type * as THREE from 'three';
import type { HotspotId } from '@/room/types';
export function resolveHotspotId(
  obj: THREE.Object3D,
  stopAt: THREE.Object3D | null,
): HotspotId | null {
  let curr: THREE.Object3D | null = obj;
  while (curr && curr !== stopAt) {
    const n = curr.name || '';
    if (n.startsWith('Hotspot_Shelf_Project') || n === 'Plate_Shelf_0') return 'shelf-project';
    if (n.startsWith('Hotspot_Shelf_Tool') || n === 'Plate_Shelf_1') return 'shelf-tool';
    if (n.startsWith('Hotspot_Shelf_Explore') || n === 'Plate_Shelf_2') return 'shelf-explore';
    if (n.startsWith('Hotspot_Shelf_Daily') || n === 'Plate_Shelf_3') return 'shelf-daily';
    if (n.startsWith('Hotspot_Shelf_Xiaomeng') || n === 'Plate_Shelf_4') return 'shelf-xiaomeng';
    if (
      n.startsWith('Hotspot_TV_Game') ||
      n.startsWith('Hotspot_Arcade') ||
      n.startsWith('Screen_CRT')
    ) {
      return 'tv-game';
    }
    if (
      n.startsWith('Hotspot_Cal_Notice') ||
      n.startsWith('Hotspot_Calendar_Notice') ||
      n.startsWith('Face_Calendar')
    ) {
      return 'calendar-notice';
    }
    if (
      n.startsWith('Hotspot_Gallery_Wall') ||
      n.startsWith('Hotspot_Gallery') ||
      n.startsWith('Art_Gallery_') ||
      n.startsWith('Mesh_GalleryFrame_')
    ) {
      return 'gallery-wall';
    }
    if (
      n.startsWith('Hotspot_Board_Tags') ||
      n.startsWith('Hotspot_Ledger_Tags') ||
      n.startsWith('Face_Cork')
    ) {
      return 'board-tags';
    }
    if (n.startsWith('Hotspot_Desk_About') || n.startsWith('Screen_Monitor')) return 'desk-about';
    if (
      n.startsWith('Hotspot_Scope') ||
      n.startsWith('Hotspot_Telescope') ||
      n.startsWith('Scope_ObjLens') ||
      n === 'Mesh_SkylightGlass'
    ) {
      return 'scope-door';
    }
    if (n.startsWith('Hotspot_Clock') || n.startsWith('Wall_Clock_')) return 'clock-time';
    if (n.startsWith('Hotspot_Lamp')) return 'lamp-toggle';
    curr = curr.parent;
  }
  return null;
}
