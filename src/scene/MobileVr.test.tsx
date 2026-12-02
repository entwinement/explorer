// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { sensorQuaternion, useMobileVr } from './MobileVr';
import { Vector3 } from 'three';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function sensors(permission: string) {
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('DeviceOrientationEvent', { requestPermission: vi.fn().mockResolvedValue(permission) });
}
it('refuses denied sensor permissions and allows retry', async () => {
  sensors('denied');
  const { result } = renderHook(() => useMobileVr(true));
  await act(() => result.current.enter());
  expect(result.current.active).toBe(false);
  expect(result.current.error).toContain('denied');
  sensors('granted');
  await act(() => result.current.enter());
  expect(result.current.active).toBe(true);
  expect(result.current.error).toBe('');
  act(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })));
  expect(result.current.active).toBe(false);
});
it('requires HTTPS and exits when the tour is unavailable', async () => {
  sensors('granted');
  vi.stubGlobal('isSecureContext', false);
  const { result, rerender } = renderHook(({ available }) => useMobileVr(available), { initialProps: { available: true } });
  await act(() => result.current.enter());
  expect(result.current.error).toContain('HTTPS');
  vi.stubGlobal('isSecureContext', true);
  await act(() => result.current.enter());
  rerender({ available: false });
  expect(result.current.active).toBe(false);
});
it('corrects camera orientation for portrait and landscape screens', () => {
  const portrait = sensorQuaternion(0, 90, 0, 0);
  expect(portrait.angleTo(sensorQuaternion(0, 90, 0, 0))).toBe(0);
  expect(new Vector3(0, 0, -1).applyQuaternion(portrait).z).toBeCloseTo(-1);
  const landscape = sensorQuaternion(0, 90, 0, 90);
  expect(new Vector3(0, 1, 0).applyQuaternion(landscape).x).toBeCloseTo(1);
  expect(landscape.length()).toBeCloseTo(1);
});
