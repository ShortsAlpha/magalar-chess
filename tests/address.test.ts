import { expect, it } from 'vitest';
import { networkOf } from '../worker/address';

it('puts every spelling of one /64 together', () => {
  const same = ['2a02:e0::1', '2a02:e0::2', '2A02:00e0:0:0::9', '2a02:e0:0:0:1:2:3:4', '2a02:e0::ffff:0:1'];
  expect(new Set(same.map(networkOf)).size).toBe(1);
  expect(networkOf('2a02:e0::1')).not.toBe(networkOf('2a02:e0:0:1::1'));
  expect(networkOf('2a02:e0:1:2:3:4:5:6')).toBe('2a02:e0:1:2::/64');
  expect(networkOf('::1')).toBe('0:0:0:0::/64');
  expect(networkOf('203.0.113.7')).toBe('203.0.113.7');
  expect(networkOf('::ffff:203.0.113.7')).toBe('203.0.113.7');
});
