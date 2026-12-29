'use strict';

/**
 * What the chat of a workspace is doing in the list of workspaces (#1680):
 * an approval card waits for the user, or a run is under way. Anything else
 * has no state.
 */
const WORKSPACE_ROOM_STATES = Object.freeze({ WAITING: 'waiting', WORKING: 'working' });

module.exports = { WORKSPACE_ROOM_STATES };
