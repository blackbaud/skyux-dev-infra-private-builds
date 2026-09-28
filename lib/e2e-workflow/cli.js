"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.E2eWorkflowModule = void 0;
exports.getWorkflowEvent = getWorkflowEvent;
exports.getPrNumber = getPrNumber;
const handler_1 = require("./handler");
function builder(argv) {
    return argv
        .option('workflowTrigger', {
        type: 'string',
        coerce: getWorkflowEvent,
        demandOption: true,
        requiresArg: true,
        choices: ['merge_group', 'pull_request', 'pull_request_target', 'push'],
        default: process.env.GITHUB_EVENT_NAME,
        description: 'The workflow trigger.',
        defaultDescription: 'GITHUB_EVENT_NAME',
    })
        .option('pr', {
        type: 'number',
        default: process.env.GITHUB_REF,
        description: 'The pull request number.',
        defaultDescription: 'derived from GITHUB_REF',
        coerce: getPrNumber,
    })
        .option('branch', {
        type: 'string',
        default: process.env.GITHUB_REF_NAME,
        description: 'The name of the branch.',
        defaultDescription: 'GITHUB_REF_NAME',
    })
        .option('skipE2e', {
        type: 'boolean',
        default: false,
        description: 'Whether to skip e2e tests.',
        defaultDescription: 'false',
    });
}
exports.E2eWorkflowModule = {
    builder,
    handler: handler_1.getE2eWorkflow,
    command: 'e2e-workflow',
    describe: 'Builds the matrix of projects to run e2e tests on.',
};
function getWorkflowEvent(value) {
    return value;
}
function getPrNumber(arg) {
    const number = parseInt(`${arg}`, 10);
    if (!isNaN(number)) {
        return number;
    }
    if (typeof arg === 'string' && arg.startsWith('refs/pull/')) {
        return parseInt(arg.split('/')[2], 10);
    }
    return 0;
}
