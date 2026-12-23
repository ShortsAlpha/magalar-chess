import { expect, it } from 'vitest';
import { secureAddress } from './https';

const to = (href: string) => { const { protocol, hostname } = new URL(href); return secureAddress({ protocol, hostname, href }); };

it('goes to the same address with https, invite and all', () => {
  expect(to('http://masa.example.com/')).toBe('https://masa.example.com/');
  expect(to('http://masa.example.com/masa/CAY7K?a=http://x#davet=abc')).toBe('https://masa.example.com/masa/CAY7K?a=http://x#davet=abc');
  expect(to('http://8.8.8.8/')).toBe('https://8.8.8.8/');
  expect([to('http://10.example.com/'), to('http://localhost.example.com/'), to('http://172.15.0.1/')]).not.toContain(null);
});

it.each([
  'https://masa.example.com/', 'http://localhost:5180/', 'http://masa.localhost/', 'http://laptop:5180/', 'http://laptop.local/', 'http://127.0.0.1:8790/masa/X',
  'http://10.0.0.4/', 'http://172.16.3.1/', 'http://172.31.255.9:5180/', 'http://192.168.1.20:5180/', 'http://169.254.1.1/', 'http://[::1]:5180/', 'http://[fd12:3456::1]/', 'http://[fe80::1]/',
])('stays at %s', (href) => expect(to(href)).toBeNull());
