import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import { versions } from '../../src/config/versions.js';
import { endpoints } from '../../src/endpoints/index.js';
import { since } from '../../src/utils/helpers.js';

// Served in v6 but left out of its list on purpose, the endpoint being deprecated there
const UNLISTED = new Set(['v6:hyperplanning']);

/**
 * Tells whether a version serves a declared contract, from its `since` and `until` bounds.
 *
 * @param version - Version string (e.g. "v6")
 * @param endpoint - Declared contract
 * @returns true if the version answers the endpoint
 */
const serves = (version: string, endpoint: (typeof endpoints)[number]): boolean =>
    (!endpoint.since || since(version, endpoint.since)) && (!endpoint.until || !since(version, endpoint.until + 1));

describe('versions', () => {
    for (const version of Object.keys(versions)) {
        test(`${version} lists every declared endpoint it serves`, () => {
            const listed = versions[version]!.endpoints;

            for (const endpoint of endpoints) {
                if (!serves(version, endpoint) || UNLISTED.has(`${version}:${endpoint.name}`)) continue;

                const paths = (listed[endpoint.method] ?? []).flatMap((e) => (e.path ? [e.path] : []));
                assert.ok(
                    paths.some(
                        (path) =>
                            path === endpoint.path ||
                            path.startsWith(`${endpoint.path}?`) ||
                            path.startsWith(`${endpoint.path}(`),
                    ),
                    `${version} serves ${endpoint.method.toUpperCase()} ${endpoint.path} but does not list it`,
                );
            }
        });

        test(`${version} lists no declared endpoint it does not serve`, () => {
            for (const endpoint of endpoints) {
                if (serves(version, endpoint)) continue;

                const paths = (versions[version]!.endpoints[endpoint.method] ?? []).flatMap((e) =>
                    e.path ? [e.path] : [],
                );
                assert.ok(
                    !paths.some((path) => path === endpoint.path || path.startsWith(`${endpoint.path}?`)),
                    `${version} lists ${endpoint.path}, which it does not serve`,
                );
            }
        });
    }

    test('the exemption holds: hyperplanning is declared and absent from the v6 list', () => {
        assert.ok(endpoints.some((endpoint) => endpoint.name === 'hyperplanning'));
        const paths = versions.v6!.endpoints.post.flatMap((e) => (e.path ? [e.path] : []));
        assert.ok(!paths.includes('/hyperplanning'));
    });
});
