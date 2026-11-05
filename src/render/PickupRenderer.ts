import * as THREE from 'three';
import type { Pickup, PickupKind } from '../sim/DoodleDash';

const CAPACITY: Record<PickupKind, number> = { star: 120, boost: 16, ghost: 16, siren: 16, clock: 16 };

function starGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.55 : 1.35;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: false }).center();
}

function sirenGeometry(): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(0.55, 0.95, 1.5, 8);
}

/** Floating collectibles of a Doodle Dash run, drawn as instanced ink doodles. */
export class PickupRenderer {
  readonly group = new THREE.Group();
  private readonly meshes: Record<PickupKind, THREE.InstancedMesh>;
  private readonly dummy = new THREE.Object3D();

  constructor() {
    const make = (kind: PickupKind, geometry: THREE.BufferGeometry, color: number) => {
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.35 }), CAPACITY[kind]);
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    this.meshes = {
      star: make('star', starGeometry(), 0xf2b630),
      boost: make('boost', new THREE.ConeGeometry(0.8, 2.6, 6), 0xff7a3d),
      ghost: make('ghost', new THREE.IcosahedronGeometry(1.05, 1), 0x8fcff5),
      siren: make('siren', sirenGeometry(), 0xe0433a),
      clock: make('clock', new THREE.TorusGeometry(0.9, 0.3, 8, 20), 0x3fae6a),
    };
  }

  /** `zoom` enlarges the doodles so they stay readable from a high top-down camera. */
  update(pickups: readonly Pickup[], time: number, zoom = 1): void {
    const counts: Record<PickupKind, number> = { star: 0, boost: 0, ghost: 0, siren: 0, clock: 0 };
    for (const p of pickups) {
      const mesh = this.meshes[p.kind];
      const i = counts[p.kind];
      if (i >= CAPACITY[p.kind]) continue;
      const phase = p.id * 0.7;
      const bob = Math.sin(time * 3 + phase) * 0.35;
      this.dummy.position.set(p.pos.x, ((p.kind === 'star' ? 1.7 : 2.2) + bob) * zoom, p.pos.y);
      this.dummy.rotation.set(p.kind === 'boost' ? Math.sin(time * 2 + phase) * 0.4 : 0, time * 2.2 + phase, 0);
      const pulse = p.kind === 'star' ? 1 : 1.1 + Math.sin(time * 5 + phase) * 0.12;
      this.dummy.scale.setScalar(pulse * zoom);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
      counts[p.kind] = i + 1;
    }
    for (const kind of Object.keys(this.meshes) as PickupKind[]) {
      const mesh = this.meshes[kind];
      mesh.count = counts[kind];
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
