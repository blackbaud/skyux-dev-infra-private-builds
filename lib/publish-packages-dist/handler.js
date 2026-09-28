"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.publishPackagesDist = publishPackagesDist;
const fs_extra_1 = require("fs-extra");
const node_assert_1 = __importDefault(require("node:assert"));
const path_1 = require("path");
const get_publishable_projects_1 = require("../get-publishable-projects");
const dist_tag_1 = require("../utils/dist-tag");
const npm_1 = require("../utils/npm");
const offset_versions_1 = require("../utils/offset-versions");
const spawn_1 = require("../utils/spawn");
const CWD = process.cwd();
async function createNpmrcFile(npmToken) {
    await (0, spawn_1.runCommand)('npm', [
        'config',
        'set',
        'registry=https://registry.npmjs.org/',
        `//registry.npmjs.org/:_authToken=${npmToken}`,
    ]);
}
/**
 * Aligns a published package's dist-tag to the given version.
 *
 * Used when we detect that `<packageName>@<packageVersion>` is already in the
 * registry but the dist-tag we intended to publish under (e.g. `latest`) does
 * not point at it — typically the result of a partial prior publish. Without
 * this, downstream verification (`check-published-packages`) would fail and
 * consumers using that dist-tag would not receive the release.
 */
async function alignDistTag(packageName, packageVersion, distTag) {
    await (0, spawn_1.runCommand)('npm', ['dist-tag', 'add', `${packageName}@${packageVersion}`, distTag], { stdio: 'inherit' });
}
async function publishPackagesDist(options) {
    const npmToken = process.env.NPM_TOKEN;
    if (!options.skipRegistryConfig && !npmToken) {
        throw new Error('Environment variable "NPM_TOKEN" not set! Abort publishing to NPM.');
    }
    const { version } = await (0, fs_extra_1.readJson)((0, path_1.join)(CWD, 'package.json'));
    const offsetVersions = Object.values((0, offset_versions_1.getOffsetVersions)(options.offsetPackageVersions ?? {}, version));
    // Since all SKY UX packages share the same version, arbitrarily choose one to get the version.
    const versions = await (0, npm_1.getVersions)(options.packageNameUsedToDetermineDistTags);
    if (!options.firstRun && !versions?.length) {
        throw new Error(`Unable to determine latest published version.`);
    }
    const npmPublishTag = (0, dist_tag_1.getDistTag)(version, versions);
    const commandArgs = ['publish', '--access', 'public', '--tag', npmPublishTag];
    if (options.dryRun) {
        commandArgs.push('--dry-run');
    }
    const distPackages = await (0, get_publishable_projects_1.getPublishableProjects)();
    const knownGoodNamespaces = [];
    async function checkRegistryUrl(packageName, distRoot) {
        const namespace = packageName.startsWith('@')
            ? `${packageName.split('/').shift()}:`
            : '';
        if (knownGoodNamespaces.includes(namespace)) {
            return;
        }
        const registryUrl = await (0, npm_1.getPublishRegistry)(distRoot);
        if (registryUrl !== options.expectedRegistryUrl) {
            throw new Error(`The NPM registry is not configured for '${namespace}' (expected '${options.expectedRegistryUrl}', got '${registryUrl}').`);
        }
        knownGoodNamespaces.push(namespace);
    }
    const errors = [];
    if (!options.skipRegistryConfig && npmToken) {
        await createNpmrcFile(npmToken);
    }
    // First loop through, validating that each package can be published.
    const distPackagesToPublish = [];
    for (const projectName in distPackages) {
        if (!distPackages[projectName].distRoot) {
            throw new Error(`No output path for '${projectName}'. Did you run 'skyux-dev create-packages-dist'?`);
        }
        const distRoot = (0, path_1.join)(CWD, distPackages[projectName].distRoot);
        if (!(0, fs_extra_1.existsSync)((0, path_1.join)(distRoot, 'package.json'))) {
            throw new Error(`Path '${(0, path_1.join)(distRoot, 'package.json')}' does not exist. Did you run 'skyux-dev create-packages-dist'?`);
        }
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const { name: packageName, version: packageVersion } = await (0, fs_extra_1.readJson)((0, path_1.join)(distRoot, 'package.json'));
        node_assert_1.default.ok(typeof packageName === 'string');
        node_assert_1.default.ok(typeof packageVersion === 'string');
        if (version !== packageVersion &&
            !offsetVersions.includes(packageVersion)) {
            throw new Error(`Path '${distRoot}/package.json' has version '${packageVersion}' but this release is version '${version}'${offsetVersions.length
                ? ` (or ${offsetVersions.map((v) => `'${v}'`).join(', ')})`
                : ''}. Did you run 'skyux-dev create-packages-dist'?`);
        }
        const alreadyPublishedAtTag = await (0, npm_1.checkTagVersionExists)(packageName, npmPublishTag, packageVersion);
        if (alreadyPublishedAtTag) {
            console.log(`Package '${packageName}@${packageVersion}' already published. Skipping.`);
            continue;
        }
        // Also handle the case where the exact version exists in the registry but
        // the dist-tag doesn't (yet) point to it. This makes re-runs of a
        // partially-completed publish idempotent — npm would otherwise reject
        // with E403/"cannot publish over existing version" or a transparency-log
        // 409 (TLOG_CREATE_ENTRY_ERROR). We align the dist-tag so downstream
        // verification (`check-published-packages`) and consumers using the tag
        // see the intended release.
        const versionAlreadyPublished = await (0, npm_1.checkVersionExists)(packageName, packageVersion);
        if (versionAlreadyPublished) {
            console.log(`Package '${packageName}@${packageVersion}' already published, but dist-tag '${npmPublishTag}' is not pointing to it. Aligning dist-tag and skipping publish.`);
            if (!options.dryRun) {
                await alignDistTag(packageName, packageVersion, npmPublishTag);
            }
            continue;
        }
        await checkRegistryUrl(packageName, distRoot);
        distPackagesToPublish.push({ projectName, packageName, packageVersion });
    }
    console.log(`\n\n ✅ Validated all package builds and registry configurations.\n\n`);
    // Second loop through, actually publishing each package.
    for (const { projectName, packageName, packageVersion, } of distPackagesToPublish) {
        const distRoot = (0, path_1.join)(CWD, distPackages[projectName].distRoot);
        try {
            console.log(`

==============================================================
> Run: npm ${commandArgs.join(' ')}
> Path: ${distRoot}
> Package: ${packageName}@${packageVersion}
==============================================================

`);
            await (0, spawn_1.runCommand)('npm', commandArgs, {
                cwd: distRoot,
                stdio: 'inherit',
            }).catch((err) => {
                throw new Error(`Error when publishing '${projectName}'!`, {
                    cause: err,
                });
            });
        }
        catch (err) {
            // The publish output is streamed to stdio (`inherit`), so we cannot
            // inspect the error message directly. Instead, re-query the registry to
            // see whether the version made it through. This makes the step
            // idempotent for `npm` errors that surface when an identical
            // package@version was already published in a prior partial run, e.g.:
            //   - E403 / "cannot publish over existing version"
            //   - TLOG_CREATE_ENTRY_ERROR
            //   - 409 "equivalent entry already exists" in the transparency log
            const nowPublished = await (0, npm_1.checkVersionExists)(packageName, packageVersion);
            if (nowPublished) {
                console.warn(`Publish of '${packageName}@${packageVersion}' reported an error, but the version is already present in the registry. Treating as already-published and continuing.`);
                // The publish may have failed before npm associated the dist-tag with
                // the uploaded version, so make sure it's aligned.
                if (!options.dryRun) {
                    const tagAligned = await (0, npm_1.checkTagVersionExists)(packageName, npmPublishTag, packageVersion);
                    if (!tagAligned) {
                        await alignDistTag(packageName, packageVersion, npmPublishTag).catch((tagErr) => {
                            console.error(`Failed to align dist-tag '${npmPublishTag}' for '${packageName}@${packageVersion}'.`, tagErr);
                            errors.push(tagErr);
                        });
                    }
                }
                continue;
            }
            console.error(`Failed to publish '${projectName}'!`, err);
            errors.push(err);
        }
    }
    if (errors.length > 0) {
        console.error(...errors);
        throw new Error('Errors encountered when publishing packages.');
    }
}
