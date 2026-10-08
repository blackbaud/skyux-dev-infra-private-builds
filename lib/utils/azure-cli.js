"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.truncateDescriptionLines = truncateDescriptionLines;
exports.parseAzureRemoteUrl = parseAzureRemoteUrl;
exports.azLogin = azLogin;
exports.createOrUpdatePullRequest = createOrUpdatePullRequest;
const git_1 = require("./git");
const spawn_1 = require("./spawn");
// Azure DevOps rejects PR descriptions longer than this many characters.
const AZURE_DEVOPS_MAX_DESCRIPTION_LENGTH = 4000;
/**
 * Caps a set of already-prefixed description lines (as passed to the `az`
 * `--description` argument, one per line) at `maxLength` combined characters,
 * cutting on a whole-line boundary so no bullet or link is split mid-way.
 * Trailing blank lines and dangling headings are dropped from the kept
 * content, and an ellipsis plus a truncation note are appended in their place.
 * If `maxLength` is too small to hold that note, a shorter suffix (or none at
 * all) is used so the result never exceeds `maxLength`.
 */
function truncateDescriptionLines(lines, maxLength) {
    if (lines.join('\n').length <= maxLength) {
        return lines;
    }
    // Fall back to progressively shorter suffixes so the appended note itself
    // can never push the result past `maxLength`.
    const suffixLines = [
        [
            '  …',
            '  ',
            '  _This description was truncated to fit the Azure DevOps 4000 character limit. See CHANGELOG.md for the full release notes._',
        ],
        ['  …'],
    ].find((candidate) => candidate.join('\n').length <= maxLength) ?? [];
    const suffixLength = suffixLines.join('\n').length;
    const kept = [];
    for (const line of lines) {
        const candidate = [...kept, line].join('\n').length;
        const separatorLength = suffixLines.length > 0 ? 1 : 0;
        if (candidate + separatorLength + suffixLength > maxLength) {
            break;
        }
        kept.push(line);
    }
    while (kept.length > 0 &&
        (kept[kept.length - 1].trim() === '' ||
            /^\s*#+/.test(kept[kept.length - 1].replace(/^ {2}/, '')))) {
        kept.pop();
    }
    return [...kept, ...suffixLines];
}
/**
 * Derives the Azure DevOps organization URL, project, and repository from a
 * git remote URL in either the `https://dev.azure.com/{org}/{project}/_git/{repo}`
 * or `https://{org}.visualstudio.com/[DefaultCollection/]{project}/_git/{repo}` form.
 */
function parseAzureRemoteUrl(remoteUrl) {
    let url;
    try {
        url = new URL(remoteUrl);
    }
    catch {
        throw new Error(`Unrecognized Azure DevOps remote URL: ${remoteUrl}`);
    }
    const hostname = url.hostname.toLowerCase();
    const segments = url.pathname.split('/').filter(Boolean);
    const gitIndex = segments.indexOf('_git');
    const repository = segments[gitIndex + 1];
    let organization;
    let projectSegments = [];
    if (gitIndex > 0 && repository) {
        if (hostname === 'dev.azure.com') {
            organization = `${url.protocol}//${url.host}/${segments[0]}`;
            projectSegments = segments.slice(1, gitIndex);
        }
        else if (hostname.endsWith('.visualstudio.com')) {
            organization = `${url.protocol}//${url.host}`;
            projectSegments = segments.slice(0, gitIndex);
            if (projectSegments[0]?.toLowerCase() === 'defaultcollection') {
                projectSegments = projectSegments.slice(1);
            }
        }
    }
    if (!organization || projectSegments.length !== 1) {
        throw new Error(`Unrecognized Azure DevOps remote URL: ${remoteUrl}`);
    }
    return {
        organization,
        project: decodeURIComponent(projectSegments[0]),
        repository: decodeURIComponent(repository),
    };
}
async function azLogin(config) {
    if (!process.env['AZURE_DEVOPS_EXT_PAT']) {
        await (0, spawn_1.runCommand)('az', ['account', 'list-locations', '-o', 'none'], {}, {
            logCommand: !!config?.logCommand,
        }).catch(async () => {
            await (0, spawn_1.runCommand)('az', ['login'], {}, {
                logCommand: !!config?.logCommand,
            });
        });
    }
}
async function createOrUpdatePullRequest(sourceBranch, targetBranch, title, changelogEntry, config) {
    const options = {
        workingDirectory: process.cwd(),
        logCommand: false,
        ...config,
    };
    const repoUrlString = await (0, git_1.getRemoteUrl)({
        workingDirectory: options.workingDirectory,
        logCommand: options.logCommand,
    });
    const { organization, project, repository } = parseAzureRemoteUrl(repoUrlString);
    const repoArgs = [
        `--organization`,
        organization,
        `--project`,
        project,
        `--repository`,
        repository,
    ];
    const prJson = JSON.parse(await (0, spawn_1.getCommandOutput)(`az`, [
        `repos`,
        `pr`,
        `list`,
        ...repoArgs,
        `-t`,
        targetBranch,
        `-s`,
        sourceBranch,
        `-o`,
        `json`,
    ], {
        cwd: options.workingDirectory,
        stdio: 'pipe',
    }, {
        logCommand: options.logCommand,
    }).catch((err) => {
        console.error(`Error checking for PRs: ${err}`);
        throw err;
    }));
    // Description parameter accepts multiple arguments, one per line, and we prefix with spaces to avoid hyphens being misinterpreted.
    const descriptionLines = truncateDescriptionLines(changelogEntry
        .trim()
        .split('\n')
        .map((line) => `  ${line}`), AZURE_DEVOPS_MAX_DESCRIPTION_LENGTH);
    let prLink;
    if (prJson.length === 0) {
        const newPrJson = await (0, spawn_1.getCommandOutput)(`az`, [
            `repos`,
            `pr`,
            `create`,
            ...repoArgs,
            `--source-branch`,
            sourceBranch,
            `--target-branch`,
            targetBranch,
            `--title`,
            title,
            `--description`,
            ...descriptionLines,
            `-o`,
            `json`,
        ], {
            cwd: options.workingDirectory,
            stdio: 'pipe',
        }, {
            logCommand: options.logCommand,
        }).catch((err) => {
            console.error(`Error creating PR: ${err}`);
            throw err;
        });
        prLink = `${repoUrlString}/pullrequest/${JSON.parse(newPrJson)['pullRequestId']}`;
    }
    else {
        prLink = `${repoUrlString}/pullrequest/${prJson[0]['pullRequestId']}`;
        await (0, spawn_1.getCommandOutput)(`az`, [
            `repos`,
            `pr`,
            `update`,
            // `az repos pr update` identifies the PR by ID and does not accept --project/--repository.
            `--organization`,
            organization,
            `--title`,
            title,
            `--description`,
            ...descriptionLines,
            `--id`,
            prJson[0]['pullRequestId'],
        ], {
            cwd: options.workingDirectory,
            stdio: 'ignore',
        }, {
            logCommand: options.logCommand,
        }).catch((err) => {
            console.error(`Error updating PR: ${err}`);
            throw err;
        });
    }
    const prLinkUrl = new URL(prLink);
    prLinkUrl.username = '';
    prLinkUrl.password = '';
    return { prLink: prLinkUrl.toString() };
}
