/* LifeFlow workspace schema migrations.
 * Migrations are additive and preserve unknown fields. Never discard an
 * unrecognised property during an application upgrade.
 */
export const CURRENT_WORKSPACE_SCHEMA_VERSION = 3;

function cloneValue(value) {
  if (value === undefined || value === null || typeof value !== 'object') return value;
  if (typeof structuredClone === 'function') {
    try { return structuredClone(value); } catch (_) { /* JSON fallback */ }
  }
  return JSON.parse(JSON.stringify(value));
}

export function migrateWorkspaceState(input, options = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('Workspace migration expects a saved state object.');
  }

  const defaults = options.defaults && typeof options.defaults === 'object' ? options.defaults : {};
  const currentUser = options.currentUser || input.currentUser || null;
  const source = cloneValue(input);
  const storedVersion = Number.isInteger(source.__lifeFlowSchemaVersion)
    ? source.__lifeFlowSchemaVersion
    : 0;

  if (storedVersion > CURRENT_WORKSPACE_SCHEMA_VERSION) {
    throw new Error('This workspace was saved by a newer LifeFlow version. Its data has been left untouched.');
  }

  let state = { ...cloneValue(defaults), ...source };
  let version = storedVersion;

  // Version 1 formalises the existing account-scoped workspace shape. It does
  // not rename or remove any user fields; defaults are only added when absent.
  if (version < 1) {
    ['tasks', 'notes', 'codeNotes', 'folders', 'noteLinks'].forEach(key => {
      if (!Object.prototype.hasOwnProperty.call(state, key) && Array.isArray(defaults[key])) {
        state[key] = cloneValue(defaults[key]);
      }
    });
    version = 1;
    state.__lifeFlowSchemaVersion = version;
  }

  // Version 2 adds a separate calendar-events collection; existing task dates remain untouched.
  if (version < 2) {
    if (!Array.isArray(state.events)) state.events = [];
    version = 2;
    state.__lifeFlowSchemaVersion = version;
  }

  // Version 3 gives every task an explicit position inside its kanban column so
  // that a drag-and-drop order survives a reload. Order is assigned per column,
  // in the order the tasks were already stored, so no card changes column.
  if (version < 3) {
    if (Array.isArray(state.tasks)) {
      const positions = {};
      // Respect any order a workspace already carries, then fill the gaps.
      state.tasks.forEach(task => {
        if (!task || typeof task !== 'object') return;
        if (!Number.isFinite(Number(task.order))) return;
        const column = String(task.status || 'todo');
        positions[column] = Math.max(positions[column] ?? 0, Math.trunc(Number(task.order)) + 1);
      });
      state.tasks.forEach(task => {
        if (!task || typeof task !== 'object') return;
        if (Number.isFinite(Number(task.order))) return;
        const column = String(task.status || 'todo');
        positions[column] = positions[column] ?? 0;
        task.order = positions[column]++;
      });
    }
    version = 3;
    state.__lifeFlowSchemaVersion = version;
  }

  if (currentUser) state.currentUser = currentUser;
  return { state, migrated: storedVersion !== version, fromVersion: storedVersion, toVersion: version };
}
