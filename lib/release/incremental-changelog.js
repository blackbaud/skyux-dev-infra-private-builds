"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.removePreviouslyReleasedEntries = removePreviouslyReleasedEntries;
/**
 * Starting with commit-and-tag-version 13.1.1, the changelog for a
 * prerelease is generated from the last *stable* release tag instead of
 * from the immediately preceding prerelease. That keeps the bump logic and
 * the changelog window aligned, but it means a prerelease's newest section
 * repeats every entry already published in earlier prereleases, and its
 * comparison link spans all the way back to the last stable release.
 *
 * Given the changelog exactly as commit-and-tag-version just wrote it, and
 * the tag of the release that preceded this one, this removes any entry in
 * the newest section that already appears further down the file (matched
 * by commit SHA when present, otherwise by normalized text, which covers
 * breaking-change notes), drops subsections left with no entries, and
 * repoints the newest heading's comparison link at `previousReleaseTag`.
 *
 * An "entry" is a bullet line plus every line that follows it up to the
 * next bullet or heading, since both the angular and conventionalcommits
 * presets wrap long entries and multi-line breaking-change notes onto
 * continuation lines.
 */
function removePreviouslyReleasedEntries(changelog, previousReleaseTag) {
    const { start, end } = findNewestSectionRange(changelog);
    if (start === -1) {
        return changelog;
    }
    const header = changelog.slice(0, start);
    const newestSection = changelog.slice(start, end);
    const rest = changelog.slice(end);
    const restEntries = parseEntries(rest.split('\n'));
    const knownShas = collectShas(restEntries);
    const knownEntryTexts = collectNormalizedEntryTexts(restEntries);
    const lines = newestSection.split('\n');
    const headingLine = rewriteBaseTag(lines[0], previousReleaseTag);
    const subsections = parseSubsections(lines.slice(1)).filter((subsection) => (subsection.entries = subsection.entries.filter((entry) => !isPreviouslyReleased(entry, knownShas, knownEntryTexts))).length > 0);
    return header + renderSection(headingLine, subsections) + rest;
}
/**
 * Release headings start with `# [` or `## [`, matching the two heading
 * levels commit-and-tag-version has used across preset changes.
 */
const RELEASE_HEADING_PATTERN = /^#{1,2} \[/;
function findNewestSectionRange(changelog) {
    const lines = changelog.split('\n');
    let start = -1;
    let end = changelog.length;
    let offset = 0;
    for (const line of lines) {
        if (RELEASE_HEADING_PATTERN.test(line)) {
            if (start === -1) {
                start = offset;
            }
            else {
                end = offset;
                break;
            }
        }
        offset += line.length + 1;
    }
    return { start, end };
}
const ENTRY_BULLET_PATTERN = /^[*-] /;
/**
 * Groups a list of lines into entries: each starts at a `* ` or `- ` bullet
 * and includes every following line up to the next bullet or heading line.
 * Trailing blank lines within an entry (e.g. the blank line separating it
 * from the next heading) are trimmed off.
 */
function parseEntries(lines) {
    const entries = [];
    let current;
    function flush() {
        if (current) {
            while (current.length > 0 && current[current.length - 1] === '') {
                current.pop();
            }
            entries.push(current.join('\n'));
            current = undefined;
        }
    }
    for (const line of lines) {
        if (ENTRY_BULLET_PATTERN.test(line)) {
            flush();
            current = [line];
        }
        else if (/^#{1,3} /.test(line)) {
            flush();
        }
        else if (current) {
            current.push(line);
        }
    }
    flush();
    return entries;
}
function parseSubsections(bodyLines) {
    const subsections = [];
    let currentHeading;
    let currentLines = [];
    function flush() {
        if (currentHeading !== undefined) {
            subsections.push({
                heading: currentHeading,
                entries: parseEntries(currentLines),
            });
        }
    }
    for (const line of bodyLines) {
        if (/^### /.test(line)) {
            flush();
            currentHeading = line;
            currentLines = [];
        }
        else {
            currentLines.push(line);
        }
    }
    flush();
    return subsections;
}
function renderSection(headingLine, subsections) {
    if (subsections.length === 0) {
        return `${headingLine}\n\n`;
    }
    const parts = [headingLine, ''];
    for (const subsection of subsections) {
        parts.push(subsection.heading, '', ...subsection.entries, '');
    }
    return `${parts.join('\n')}\n`;
}
const COMMIT_SHA_PATTERN = /\/commit\/([0-9a-f]{7,40})/i;
function collectShas(entries) {
    const shas = new Set();
    for (const entry of entries) {
        const match = entry.match(COMMIT_SHA_PATTERN);
        if (match) {
            shas.add(match[1].toLowerCase());
        }
    }
    return shas;
}
/**
 * Normalizes an entry to a single line for text-based comparison: strips
 * the leading bullet marker and markdown links, then collapses every line
 * (continuation lines included) into one space-separated string.
 */
function normalizeEntryText(entry) {
    return entry
        .replace(ENTRY_BULLET_PATTERN, '')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .join(' ');
}
function collectNormalizedEntryTexts(entries) {
    return new Set(entries.map(normalizeEntryText));
}
function isPreviouslyReleased(entry, knownShas, knownEntryTexts) {
    const shaMatch = entry.match(COMMIT_SHA_PATTERN);
    if (shaMatch) {
        return knownShas.has(shaMatch[1].toLowerCase());
    }
    return knownEntryTexts.has(normalizeEntryText(entry));
}
function rewriteBaseTag(headingLine, previousReleaseTag) {
    return headingLine
        .replace(/(compare\/).+?(?=\.\.\.)/, `$1${previousReleaseTag}`)
        .replace(/baseVersion=GT[^&)]+/, `baseVersion=GT${previousReleaseTag}`);
}
