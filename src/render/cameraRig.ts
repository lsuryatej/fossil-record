import * as THREE from 'three';
import { R } from '../sim/constants';

const LN = Math.log;
function sstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * One continuous rig from orbit to ground level.
 * State is a surface frame (up, fwd) plus an altitude. As altitude drops, the focus point slides from the
 * planet centre out to the surface and the view tilts towards the horizon; every quantity is a smooth
 * function of altitude, so zooming never switches modes.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  /** Direction of the point under the camera's focus. */
  readonly up = new THREE.Vector3(0.42, 0.38, 0.82).normalize();
  /** Tangent pointing to the top of the screen. */
  readonly fwd = new THREE.Vector3(0, 1, 0);
  private upT = this.up.clone();
  private fwdT = this.fwd.clone();
  alt = 300;
  altT = 300;
  minAlt = 1.6;
  maxAlt = 460;
  /** Extra tilt from user input, radians. */
  tiltBias = 0;
  /** Smoothing rates (per second) for position and zoom. Lower values give slower, more cinematic moves. */
  moveRate = 12;
  zoomRate = 6;
  /** When set, the focus point tracks this direction every frame. */
  followDir: THREE.Vector3 | null = null;
  /** Ground elevation lookup, set once the world exists. */
  heightAt: (x: number, y: number, z: number) => number = () => 0;
  private spin = new THREE.Vector2();
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private q = new THREE.Quaternion();
  readonly focus = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(32, aspect, 1, 1000);
    this.orthonormalise(this.up, this.fwd);
    this.fwdT.copy(this.fwd);
  }

  private orthonormalise(up: THREE.Vector3, fwd: THREE.Vector3): void {
    up.normalize();
    fwd.addScaledVector(up, -fwd.dot(up));
    if (fwd.lengthSq() < 1e-10) fwd.set(up.y, up.z, up.x).addScaledVector(up, -(up.x * up.y + up.y * up.z + up.z * up.x));
    fwd.normalize();
  }

  /** Radians of surface travel per pixel of drag at the current altitude. */
  private dragScale(): number {
    const pixelAngle = (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / Math.max(1, innerHeight);
    return (Math.max(this.alt, 2.5) * pixelAngle) / R;
  }

  drag(dx: number, dy: number): void {
    const k = this.dragScale();
    this.rotate(-dx * k, dy * k);
    this.spin.set(-dx * k, dy * k);
  }

  /** Rotate the frame: `ax` about the screen-up tangent, `ay` about the screen-right tangent. */
  private rotate(ax: number, ay: number): void {
    const right = this.tmp.crossVectors(this.fwdT, this.upT).normalize();
    this.q.setFromAxisAngle(this.fwdT, ax);
    this.upT.applyQuaternion(this.q);
    this.q.setFromAxisAngle(right, ay);
    this.upT.applyQuaternion(this.q);
    this.fwdT.applyQuaternion(this.q);
    this.orthonormalise(this.upT, this.fwdT);
  }

  /** Rotate heading about the focus point and adjust tilt. */
  twist(dx: number, dy: number): void {
    this.q.setFromAxisAngle(this.upT, -dx * 0.005);
    this.fwdT.applyQuaternion(this.q);
    this.tiltBias = Math.min(0.45, Math.max(-0.9, this.tiltBias + dy * 0.004));
  }

  zoom(delta: number): void {
    this.altT = Math.min(this.maxAlt, Math.max(this.minAlt, this.altT * Math.exp(delta * 0.0014)));
  }

  /** Move the focus target to a new direction, carrying the heading along so it stays tangent. */
  setFocusDir(d: THREE.Vector3): void {
    this.q.setFromUnitVectors(this.upT, this.tmp.copy(d).normalize());
    this.upT.applyQuaternion(this.q);
    this.fwdT.applyQuaternion(this.q);
    this.orthonormalise(this.upT, this.fwdT);
  }

  /** Jump to a view of the given surface direction. */
  lookAt(x: number, y: number, z: number, alt: number, snap = true): void {
    this.upT.set(x, y, z);
    this.fwdT.set(0, 1, 0);
    this.orthonormalise(this.upT, this.fwdT);
    this.altT = alt;
    this.spin.set(0, 0);
    if (snap) {
      this.up.copy(this.upT);
      this.fwd.copy(this.fwdT);
      this.alt = alt;
    }
  }

  update(dt: number, dragging: boolean): void {
    if (this.followDir) {
      this.setFocusDir(this.followDir);
      this.spin.set(0, 0);
    }
    if (!dragging && this.spin.lengthSq() > 1e-12) {
      this.rotate(this.spin.x * dt * 60, this.spin.y * dt * 60);
      this.spin.multiplyScalar(Math.exp(-dt * 4.5));
    } else if (dragging) {
      // Decay so a held-still pointer does not fling on release.
      this.spin.multiplyScalar(Math.exp(-dt * 14));
    }
    const k = 1 - Math.exp(-dt * this.moveRate);
    this.up.lerp(this.upT, k);
    this.fwd.lerp(this.fwdT, k);
    this.orthonormalise(this.up, this.fwd);
    const la = LN(this.alt) + (LN(this.altT) - LN(this.alt)) * (1 - Math.exp(-dt * this.zoomRate));
    this.alt = Math.exp(la);

    const up = this.up, fwd = this.fwd;
    const ground = Math.max(0, this.heightAt(up.x, up.y, up.z));
    const t = 1 - sstep(LN(22), LN(170), la);
    const tilt = Math.max(0, Math.min(1.42, (1.24 + this.tiltBias) * (1 - sstep(LN(3), LN(90), la))));
    const rf = t * (R + ground);
    const rc = R + ground * t + this.alt;
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    const d = -rf * ct + Math.sqrt(Math.max(0, rf * rf * ct * ct - rf * rf + rc * rc));
    this.focus.copy(up).multiplyScalar(rf);
    const pos = this.camera.position;
    pos.copy(this.focus).addScaledVector(up, d * ct).addScaledVector(fwd, -d * st);

    // Keep clear of terrain under the camera itself.
    const len = pos.length();
    const g2 = Math.max(0, this.heightAt(pos.x / len, pos.y / len, pos.z / len));
    const minR = R + g2 + 0.35;
    if (len < minR) pos.multiplyScalar(minR / len);

    this.camera.up.copy(this.tmp.copy(fwd).multiplyScalar(ct).addScaledVector(up, st));
    this.camera.lookAt(this.tmp2.copy(this.focus));
    const h = pos.length() - R;
    this.camera.near = Math.min(40, Math.max(0.04, h * 0.08));
    this.camera.far = pos.length() + R * 1.15;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }
}
