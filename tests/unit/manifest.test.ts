import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import type { Request } from 'express';

import { endpoints } from '../../src/endpoints/index.js';
import { manifest } from '../../src/manifest.js';
import * as latest from '../../src/modules/v6.js';

describe('manifest', () => {
    test('describes every declared endpoint', () => {
        assert.deepEqual(
            manifest.map((e) => e.name),
            endpoints.map((e) => e.name),
        );
    });

    test('carries no function', () => {
        for (const entry of manifest) {
            assert.ok(!('run' in entry), `${entry.name} leaks its run function`);
        }
    });

    test('runs every example to a real result', async () => {
        for (const endpoint of endpoints) {
            const values = Object.fromEntries(Object.keys(endpoint.params).map((k) => [k, undefined]));

            // The network endpoints read the caller from the request, and hyperplanning must not reach a real server
            const module = { ...latest, hyperplanning: async () => [{ summary: 'Example', start: '', end: '' }] };
            const req = {
                version: 'v6',
                module,
                ip: '203.0.113.7',
                method: 'GET',
                originalUrl: '/v6/example',
                headers: { accept: '*/*', 'user-agent': 'Mozilla/5.0' },
            } as unknown as Request;
            const result = await endpoint.run({ ...values, ...endpoint.example }, req);
            assert.ok(result, `${endpoint.name} example returned nothing`);
        }
    });

    test('describes /hash', () => {
        const hash = manifest.find((e) => e.name === 'hash');
        assert.ok(hash);
        assert.equal(hash.method, 'post');
        assert.equal(hash.category, 'security');
        assert.equal(hash.params.text?.required, true);
        assert.deepEqual(hash.params.encoding?.options, ['hex', 'base64']);
    });

    test('describes /plate', () => {
        const plate = manifest.find((e) => e.name === 'plate');
        assert.ok(plate);
        assert.equal(plate.method, 'get');
        assert.equal(plate.category, 'fakeData');
        assert.equal(plate.since, 6);
        assert.deepEqual(plate.params.mode?.options, ['fake', 'probable']);
        assert.equal(plate.params.mode?.default, 'fake');
        assert.equal(plate.params.count?.type, 'integer');
    });

    test('lists the countries of /plate as the module supports them', () => {
        const options = manifest.find((e) => e.name === 'plate')?.params.country?.options;
        const supported = ['de', 'es', 'fr', 'it', 'uk'];
        assert.deepEqual([...(options ?? [])].sort(), supported);
        for (const code of supported) assert.equal(latest.plate(code).plates.length, 1);
        assert.throws(() => latest.plate('xx'), {
            message: `Unknown country code "xx". Supported: ${supported.join(', ')}`,
        });
    });

    test('flags the option parameters that answer missing before an unknown option', () => {
        const flagged: Record<string, string> = {
            algorithms: 'method',
            matrix: 'operation',
            validate: 'type',
        };
        for (const [name, param] of Object.entries(flagged)) {
            const entry = manifest.find((e) => e.name === name)?.params[param];
            assert.equal(entry?.required, true, `${name}.${param} is required`);
            assert.match(entry?.missing ?? '', /^Please provide a valid /, `${name}.${param} has a missing text`);
        }
        assert.equal(manifest.find((e) => e.name === 'validate')?.params.value?.required, undefined);
    });
});
