import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Euler, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { StereoEffect } from 'three/addons/effects/StereoEffect.js';

export function sensorQuaternion(alpha: number, beta: number, gamma: number, screenAngle: number) {
  return new Quaternion().setFromEuler(new Euler(MathUtils.degToRad(beta), MathUtils.degToRad(alpha), -MathUtils.degToRad(gamma), 'YXZ'))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -MathUtils.degToRad(screenAngle)));
}

export function useMobileVr(available: boolean) {
  const container = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [recenter, setRecenter] = useState(0);
  const generation = useRef(0);
  const exit = useCallback(() => {
    generation.current++;
    setActive(false); setPending(false);
    if (document.fullscreenElement === container.current) void document.exitFullscreen().catch(() => {});
  }, []);
  useEffect(() => { if (!available) exit(); }, [available, exit]);
  useEffect(() => () => { generation.current++; }, []);
  useEffect(() => {
    if (!active) return;
    const key = (e: KeyboardEvent) => { if (e.code === 'Escape') { e.stopImmediatePropagation(); exit(); } };
    const fullscreen = () => { if (!document.fullscreenElement) exit(); };
    window.addEventListener('keydown', key, true);
    document.addEventListener('fullscreenchange', fullscreen);
    return () => {
      window.removeEventListener('keydown', key, true);
      document.removeEventListener('fullscreenchange', fullscreen);
    };
  }, [active, exit]);
  const enter = async () => {
    if (pending || !available) return;
    setError('');
    if (!window.isSecureContext || !window.DeviceOrientationEvent) {
      setError('VR requires HTTPS and a phone with orientation sensors.'); return;
    }
    const id = ++generation.current;
    setPending(true);
    try {
      const orientation = DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };
      // Invoke permission directly from the tap, before any other await.
      const permission = orientation.requestPermission?.();
      if (permission && await permission !== 'granted') throw new Error('Motion permission was denied. Enable it in browser settings and try again.');
      if (id !== generation.current) return;
      setActive(true);
      // Fullscreen and orientation locking are optional on mobile browsers.
      try {
        await container.current?.requestFullscreen?.();
        const orientationLock = screen.orientation as ScreenOrientation & { lock?: (value: string) => Promise<void> };
        if (id === generation.current && document.fullscreenElement === container.current) await orientationLock.lock?.('landscape');
      } catch { /* CSS viewport mode remains available. */ }
    } catch (reason) {
      if (id === generation.current) setError(reason instanceof Error ? reason.message : 'Could not start VR.');
    } finally { if (id === generation.current) setPending(false); }
  };
  return { container, active: active && available, pending, error, enter, exit, recenter, center: () => setRecenter(value => value + 1) };
}

export function MobileVrRenderer({ recenter, pointId, rotation, onSensorMissing }: { recenter: number; pointId: string; rotation: [number, number, number]; onSensorMissing: (missing: boolean) => void }) {
  const { camera, gl, invalidate } = useThree();
  const effect = useMemo(() => new StereoEffect(gl), [gl]);
  useEffect(() => {
    if (!(camera instanceof PerspectiveCamera)) return;
    const fov = camera.fov;
    camera.fov = 80; camera.updateProjectionMatrix();
    effect.setEyeSeparation(0.064); // Scene units are metres.
    return () => {
      camera.fov = fov; camera.updateProjectionMatrix();
      gl.setScissorTest(false);
      const canvas = gl.domElement;
      gl.setViewport(0, 0, canvas.width / gl.getPixelRatio(), canvas.height / gl.getPixelRatio());
      invalidate();
    };
  }, [camera, gl, effect, invalidate]);
  const [rx, ry, rz] = rotation;
  useEffect(() => {
    const base = new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'XYZ'));
    let offset: Quaternion | undefined;
    let received = false;
    onSensorMissing(false);
    const timeout = window.setTimeout(() => { if (!received) onSensorMissing(true); }, 4000);
    const update = (event: DeviceOrientationEvent) => {
      if (event.alpha === null || event.beta === null || event.gamma === null) return;
      received = true; onSensorMissing(false);
      const angle = screen.orientation?.angle ?? (window as Window & { orientation?: number }).orientation ?? 0;
      const rotation = sensorQuaternion(event.alpha, event.beta, event.gamma, angle);
      offset ??= base.clone().multiply(rotation.clone().invert());
      camera.quaternion.copy(offset).multiply(rotation);
      invalidate();
    };
    window.addEventListener('deviceorientation', update);
    return () => { clearTimeout(timeout); window.removeEventListener('deviceorientation', update); camera.quaternion.copy(base); invalidate(); };
  }, [camera, invalidate, recenter, pointId, rx, ry, rz, onSensorMissing]);
  useFrame(({ scene }) => { effect.render(scene, camera); }, 1);
  return null;
}
