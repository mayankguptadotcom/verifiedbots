import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseFeed } from '../src/lib/feeds/parsers.js';

const fx = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

describe('parseFeed', () => {
  it('parses Google-style prefixes JSON (ipv4 + ipv6)', () => {
    expect(parseFeed('prefixes', fx('google_prefixes.json'))).toEqual([
      '66.249.64.0/27',
      '66.249.64.32/27',
      '2001:4860:4801:10::/64',
    ]);
  });
  it('parses Stripe WEBHOOKS JSON', () => {
    expect(parseFeed('stripe_webhooks', fx('stripe_webhooks.json'))).toEqual([
      '3.18.12.63',
      '3.130.192.231',
      '13.235.14.237',
    ]);
  });
  it('parses GitHub meta with a selector', () => {
    expect(parseFeed('github_meta', fx('github_meta.json'), 'hooks')).toEqual([
      '192.30.252.0/22',
      '185.199.108.0/22',
    ]);
  });
  it('resolves dot-path selectors into nested objects (Datadog/Grafana shapes)', () => {
    const datadog = '{"version":1,"synthetics":{"prefixes_ipv4":["1.2.3.0/24","5.6.7.0/24"],"prefixes_ipv6":["2001:db8::/32"]}}';
    expect(parseFeed('github_meta', datadog, 'synthetics.prefixes_ipv4')).toEqual(['1.2.3.0/24', '5.6.7.0/24']);
    expect(parseFeed('github_meta', datadog, 'synthetics.prefixes_ipv6')).toEqual(['2001:db8::/32']);
  });
  it('throws when a dot-path segment is missing or not an object', () => {
    expect(() => parseFeed('github_meta', '{"synthetics":{"a":[]}}', 'synthetics.b')).toThrow(/unparseable feed/);
    expect(() => parseFeed('github_meta', '{"synthetics":"nope"}', 'synthetics.a')).toThrow(/unparseable feed/);
  });
  it('parses an object of keyed arrays via a wildcard selector (New Relic shape)', () => {
    const got = parseFeed('keyed_arrays', fx('newrelic_keyed_arrays.json'), '*');
    expect(got.length).toBe(63);
    expect(got.slice(0, 3)).toEqual(['44.202.178.0/24', '44.202.180.0/23', '44.210.68.0/24']);
    expect(got).toContain('212.32.1.32/28');
  });
  it('descends past the wildcard into a named array (Ghost Inspector shape)', () => {
    const got = parseFeed('keyed_arrays', fx('ghostinspector_keyed_arrays.json'), 'data.*.ips');
    expect(got.length).toBe(38);
    expect(got.slice(0, 2)).toEqual(['52.4.55.112', '52.20.108.143']);
  });
  it('reads keyed arrays in document order', () => {
    const doc = '{"b":["2.2.2.2"],"a":["1.1.1.1"]}';
    expect(parseFeed('keyed_arrays', doc, '*')).toEqual(['2.2.2.2', '1.1.1.1']);
  });
  it('throws on a keyed_arrays selector without exactly one wildcard', () => {
    const doc = '{"a":["1.1.1.1"]}';
    expect(() => parseFeed('keyed_arrays', doc)).toThrow(/requires a selector/);
    expect(() => parseFeed('keyed_arrays', doc, 'a')).toThrow(/no "\*" segment/);
    expect(() => parseFeed('keyed_arrays', '{"a":{"b":{"c":["1.1.1.1"]}}}', '*.*')).toThrow(/more than one "\*" segment/);
  });
  it('throws when a keyed_arrays branch is missing, not an array, or not all strings', () => {
    expect(() => parseFeed('keyed_arrays', '{"a":"nope"}', '*')).toThrow(/does not hold an array/);
    expect(() => parseFeed('keyed_arrays', '{"a":[1,2]}', '*')).toThrow(/non-string entry/);
    expect(() => parseFeed('keyed_arrays', '{"d":{"a":{"nope":[]}}}', 'd.*.ips')).toThrow(/does not hold an array/);
    expect(() => parseFeed('keyed_arrays', '{"d":{"a":"nope"}}', 'd.*.ips')).toThrow(/does not resolve to an array/);
    expect(() => parseFeed('keyed_arrays', '{"d":"nope"}', 'd.*')).toThrow(/does not resolve to an object/);
    expect(() => parseFeed('keyed_arrays', '{}', '*')).toThrow(/no keys/);
  });
  it('parses plain text lines, skipping blanks', () => {
    expect(parseFeed('text_lines', fx('uptimerobot.txt'))).toEqual([
      '69.162.124.226',
      '69.162.124.227',
      '2607:ff68:107::3',
    ]);
  });
  it('throws on malformed input', () => {
    expect(() => parseFeed('prefixes', 'not json')).toThrow(/unparseable feed/);
    expect(() => parseFeed('prefixes', '{"nope": []}')).toThrow(/unparseable feed/);
    expect(() => parseFeed('github_meta', fx('github_meta.json'), 'missing_key')).toThrow(/unparseable feed/);
  });
  it('throws on non-object JSON bodies', () => {
    expect(() => parseFeed('prefixes', 'null')).toThrow(/unparseable feed/);
    expect(() => parseFeed('stripe_webhooks', '42')).toThrow(/unparseable feed/);
    expect(() => parseFeed('github_meta', '[]', 'hooks')).toThrow(/unparseable feed/);
  });
  it('throws on non-string elements instead of passing garbage through', () => {
    expect(() => parseFeed('stripe_webhooks', '{"WEBHOOKS":[1,null,"3.3.3.3"]}')).toThrow(/unparseable feed/);
    expect(() => parseFeed('github_meta', '{"hooks":["1.2.3.0/24",{}]}', 'hooks')).toThrow(/unparseable feed/);
    expect(() => parseFeed('prefixes', '{"prefixes":[{"ipv4Prefix":"1.2.3.0/24"},{"other":1}]}')).toThrow(/unparseable feed/);
  });
  it('parses a bare JSON array of strings', () => {
    expect(parseFeed('json_array', '["1.2.3.0/24", "5.6.7.8"]')).toEqual(['1.2.3.0/24', '5.6.7.8']);
  });
  it('rejects json_array bodies that are not arrays of strings', () => {
    expect(() => parseFeed('json_array', '{"a":1}')).toThrow(/unparseable feed/);
    expect(() => parseFeed('json_array', '[1,2]')).toThrow(/unparseable feed/);
    expect(() => parseFeed('json_array', 'nope')).toThrow(/unparseable feed/);
  });

  // ip_objects: an array of single-address objects rather than strings. Both bodies below are
  // trimmed from the live feeds this format exists for —
  // https://integralads.com/policy-docs/iasbot.json (bare addresses under "publicIPs") and
  // https://www.smartology.net/smartologybot.json (prefixes under "cidrs").
  it('parses an array of single-address objects', () => {
    expect(
      parseFeed('ip_objects', '{"creationTime":"2026-02-18T00:00:00","publicIPs":[{"ipv4":"3.217.168.199"},{"ipv4":"92.42.105.32"}]}', 'publicIPs'),
    ).toEqual(['3.217.168.199', '92.42.105.32']);
    expect(parseFeed('ip_objects', '{"cidrs":[{"ipv4":"18.139.53.199/32"},{"ipv6":"2001:db8::/32"}]}', 'cidrs')).toEqual([
      '18.139.53.199/32',
      '2001:db8::/32',
    ]);
  });
  it('resolves an ip_objects selector as a dot-path', () => {
    expect(parseFeed('ip_objects', '{"a":{"b":[{"ipv4":"1.2.3.4"}]}}', 'a.b')).toEqual(['1.2.3.4']);
  });
  // An entry may carry BOTH addresses — a dual-stacked probe fleet publishes one object per
  // host — and both must be read, or every v6 probe is dropped from a list that looks full.
  it('reads both addresses when an ip_objects entry carries ipv4 and ipv6', () => {
    expect(
      parseFeed(
        'ip_objects',
        '{"probes":[{"ipv4":"206.81.24.74","ipv6":"2a03:b0c0:3:d0::fae:a001","hostname":"be0f5ba2c6.scan.leakix.org","country-iso":"DE"},{"ipv4":"165.227.84.14","ipv6":"2604:a880:400:d0::24c8:8001"}]}',
        'probes',
      ),
    ).toEqual([
      '206.81.24.74',
      '2a03:b0c0:3:d0::fae:a001',
      '165.227.84.14',
      '2604:a880:400:d0::24c8:8001',
    ]);
    // Mixed single-key and dual-key entries in one document.
    expect(
      parseFeed('ip_objects', '{"p":[{"ipv4":"1.2.3.4"},{"ipv4":"5.6.7.8","ipv6":"2001:db8::1"},{"ipv6":"2001:db8::2"}]}', 'p'),
    ).toEqual(['1.2.3.4', '5.6.7.8', '2001:db8::1', '2001:db8::2']);
  });
  // The live LeakIX probe list, saved verbatim: 94 dual-stacked probes under "probes", so a
  // parser that took one address per object would publish exactly half of the fleet.
  it('parses the LeakIX probe list with both address families', () => {
    const out = parseFeed('ip_objects', fx('leakix_ip_objects.json'), 'probes');
    expect(out).toHaveLength(188);
    expect(out.filter((a) => a.includes(':'))).toHaveLength(94);
    expect(out.slice(0, 2)).toEqual(['206.81.24.74', '2a03:b0c0:3:d0::fae:a001']);
  });
  it('rejects ip_objects bodies that do not serve the declared shape', () => {
    const body = '{"publicIPs":[{"ipv4":"1.2.3.4"}]}';
    expect(() => parseFeed('ip_objects', body)).toThrow(/requires a selector/);
    expect(() => parseFeed('ip_objects', body, 'missing')).toThrow(/unparseable feed/);
    expect(() => parseFeed('ip_objects', '{"publicIPs":"nope"}', 'publicIPs')).toThrow(/unparseable feed/);
    // A string entry is the `github_meta` shape, not this one, and must not pass silently.
    expect(() => parseFeed('ip_objects', '{"publicIPs":["1.2.3.4"]}', 'publicIPs')).toThrow(/not an object/);
    expect(() => parseFeed('ip_objects', '{"publicIPs":[{"addr":"1.2.3.4"}]}', 'publicIPs')).toThrow(/missing ipv4\/ipv6/);
    expect(() => parseFeed('ip_objects', '{"publicIPs":[{"ipv4":42}]}', 'publicIPs')).toThrow(/missing ipv4\/ipv6/);
    expect(() => parseFeed('ip_objects', '[]', 'publicIPs')).toThrow(/unparseable feed/);
  });

  // SAIL (draft-kelley-webbotauth-sail-00). Fixture is the live body of
  // https://claude.com/.well-known/sail, which publishes nine addresses in one prefix set
  // bound to the Claude-Agent service.
  it('parses a SAIL document, selecting a named service', () => {
    expect(parseFeed('sail', fx('anthropic_sail.toml'), 'Claude-Agent')).toEqual([
      '136.71.21.147',
      '34.31.25.14',
      '34.67.187.248',
      '34.71.122.171',
      '34.70.177.231',
      '34.66.255.143',
      '34.68.65.207',
      '34.171.207.92',
      '34.60.73.195',
    ]);
  });
  it('returns every prefix set when no SAIL service is selected', () => {
    expect(parseFeed('sail', fx('anthropic_sail.toml'))).toHaveLength(9);
  });
  it('unions ipv4 and ipv6 prefixes across the sets a service binds', () => {
    const doc = [
      'schema = "draft-kelley-webbotauth-sail-00"',
      '[[prefix_sets]]',
      'name = "a"',
      'ipv4_prefixes = ["1.2.3.0/24"]',
      'ipv6_prefixes = ["2001:db8::/32"]',
      '[[prefix_sets]]',
      'name = "b"',
      'ipv4_prefixes = [',
      '  "5.6.7.0/24", # a comment inside the array',
      ']',
      '[[services]]',
      'name = "Svc"',
      'prefix_sets = ["a", "b"]',
    ].join('\n');
    expect(parseFeed('sail', doc, 'Svc')).toEqual(['1.2.3.0/24', '2001:db8::/32', '5.6.7.0/24']);
  });
  it('throws rather than under-reporting when a SAIL service or prefix set is missing', () => {
    const doc = '[[prefix_sets]]\nname = "a"\nipv4_prefixes = ["1.2.3.0/24"]\n[[services]]\nname = "Svc"\nprefix_sets = ["ghost"]\n';
    expect(() => parseFeed('sail', doc, 'Svc')).toThrow(/unknown prefix set "ghost"/);
    expect(() => parseFeed('sail', doc, 'Other')).toThrow(/no \[\[services\]\] entry named "Other"/);
    expect(() => parseFeed('sail', 'schema = "x"\n')).toThrow(/declares no prefix_sets/);
    expect(() => parseFeed('sail', '[[prefix_sets]]\nname = "a"\nipv4_prefixes = ["1.2.3.0/24"\n')).toThrow(
      /unterminated array/,
    );
  });
  it('rejects duplicate SAIL table names instead of overwriting them', () => {
    const dupSet = '[[prefix_sets]]\nname = "a"\nipv4_prefixes = ["1.2.3.0/24"]\n[[prefix_sets]]\nname = "a"\nipv4_prefixes = ["5.6.7.0/24"]\n';
    expect(() => parseFeed('sail', dupSet)).toThrow(/duplicate prefix set name "a"/);
    const dupSvc =
      '[[prefix_sets]]\nname = "a"\nipv4_prefixes = ["1.2.3.0/24"]\n[[services]]\nname = "S"\nprefix_sets = ["a"]\n[[services]]\nname = "S"\nprefix_sets = ["a"]\n';
    expect(() => parseFeed('sail', dupSvc, 'S')).toThrow(/duplicate service name "S"/);
  });
  it('does not treat a # inside a quoted SAIL string as a comment', () => {
    const doc = '[[prefix_sets]]\nname = "has # hash"\nipv4_prefixes = ["1.2.3.0/24"]\n[[services]]\nname = "S"\nprefix_sets = ["has # hash"]\n';
    expect(parseFeed('sail', doc, 'S')).toEqual(['1.2.3.0/24']);
  });
});
