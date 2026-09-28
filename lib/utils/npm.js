"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getVersions = getVersions;
exports.checkTagVersionExists = checkTagVersionExists;
exports.checkVersionExists = checkVersionExists;
exports.getVersion = getVersion;
exports.getDistTags = getDistTags;
exports.getPublishRegistry = getPublishRegistry;
const spawn_1 = require("./spawn");
/**
 * Gets the published versions of an NPM package.
 */
async function getVersions(packageName) {
    return (0, spawn_1.getCommandOutput)('npm', ['view', packageName, 'versions', '--json'])
        .then((versions) => JSON.parse(versions))
        .then((versions) => Array.isArray(versions) ? versions : [versions])
        .catch(() => []);
}
/**
 * Checks if a given version exists for an NPM package.
 */
async function checkTagVersionExists(packageName, distTag, version) {
    return getDistTags(packageName)
        .then((tags) => distTag in tags && tags[distTag] === version)
        .catch(() => false);
}
/**
 * Checks if a given version of an NPM package has been published,
 * regardless of which dist-tag (if any) currently points to it.
 *
 * Uses a targeted `npm view <pkg>@<version>` query so the registry only
 * returns data for the requested version (rather than the package's full
 * version history).
 */
async function checkVersionExists(packageName, version) {
    return (0, spawn_1.getCommandOutput)('npm', [
        'view',
        `${packageName}@${version}`,
        'version',
        '--json',
    ])
        .then((output) => {
        // When the version doesn't exist on the registry but the package does,
        // npm exits 0 with empty stdout.
        if (!output) {
            return false;
        }
        const parsed = JSON.parse(output);
        return Array.isArray(parsed)
            ? parsed.includes(version)
            : parsed === version;
    })
        .catch(() => false);
}
/**
 * Get the version for an NPM package.
 */
async function getVersion(packageName) {
    return (0, spawn_1.getCommandOutput)('npm', [
        'view',
        packageName,
        'version',
        '--json',
    ]).then((npmVersion) => JSON.parse(npmVersion));
}
/**
 * Gets the published dist-tags for an NPM package.
 */
async function getDistTags(packageName) {
    return (0, spawn_1.getCommandOutput)('npm', [
        'view',
        packageName,
        'dist-tags',
        '--json',
    ]).then((distTags) => JSON.parse(distTags));
}
async function getPublishRegistry(distRoot) {
    const publishDryRunResult = await (0, spawn_1.runCommand)('sh', ['-c', 'npm publish --access public --tag precheck --dry-run --json 2>&1'], {
        cwd: distRoot,
        stdio: 'pipe',
    });
    const match = /Publishing to (\S+) with tag precheck and public access \(dry-run\)/.exec(publishDryRunResult ?? '');
    if (!match || !match[1]) {
        throw new Error(`Unable to determine NPM registry.`);
    }
    return match[1];
}
