const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const repoRoot = path.resolve(__dirname, '..');

function loadTaskModule() {
  const source = fs.readFileSync(path.join(repoRoot, 'Updated/tasks.js'), 'utf8');
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'tasks.js' });
  return sandbox.window.LifeFlowTasksModule;
}

function controllerFor(tasks) {
  const { createTaskController } = loadTaskModule();
  const holder = { state: { tasks } };
  const stateManager = {
    getState: () => holder.state,
    setState: next => { holder.state = next; },
    flush: () => true
  };
  const controller = createTaskController({
    stateManager,
    getCurrentState: () => holder.state,
    uid: () => 'generated-' + Math.random().toString(16).slice(2)
  });
  return { controller, holder };
}

function column(holder, status) {
  // Values cross a vm realm boundary, so copy them into host arrays first.
  return Array.from(holder.state.tasks)
    .filter(task => task.status === status)
    .sort((a, b) => a.order - b.order)
    .map(task => task.title);
}

test('workspace migration assigns a board order per column and keeps content', async () => {
  const { migrateWorkspaceState } = await import(pathToFileURL(path.join(repoRoot, 'Updated/migrations.js')).href);
  const original = {
    currentUser: 'person@example.com',
    tasks: [
      { id: 1, title: 'First todo', status: 'todo' },
      { id: 2, title: 'Second todo', status: 'todo' },
      { id: 3, title: 'Doing it', status: 'doing' },
      { id: 4, title: 'Done it', status: 'done' }
    ],
    customField: { preserved: true }
  };
  const result = migrateWorkspaceState(original, { currentUser: 'person@example.com', defaults: { tasks: [], notes: [], codeNotes: [], folders: [], noteLinks: [] } });
  assert.equal(result.state.__lifeFlowSchemaVersion, 3);
  assert.equal(result.migrated, true);
  assert.deepEqual(result.state.customField, original.customField);
  assert.deepEqual(result.state.tasks.map(task => task.order), [0, 1, 0, 0]);
  assert.deepEqual(result.state.tasks.map(task => task.title), original.tasks.map(task => task.title));
});

test('migration keeps an order that is already stored', async () => {
  const { migrateWorkspaceState } = await import(pathToFileURL(path.join(repoRoot, 'Updated/migrations.js')).href);
  const state = {
    currentUser: 'person@example.com',
    tasks: [
      { id: 1, title: 'A', status: 'todo', order: 1 },
      { id: 2, title: 'B', status: 'todo', order: 0 }
    ]
  };
  const result = migrateWorkspaceState(state, { currentUser: 'person@example.com', defaults: { tasks: [] } });
  assert.equal(result.state.tasks[0].order, 1);
  assert.equal(result.state.tasks[1].order, 0);
});

test('move reorders inside a column and persists a new position', () => {
  const { controller, holder } = controllerFor([
    { id: 1, title: 'A', status: 'todo', order: 0, done: false },
    { id: 2, title: 'B', status: 'todo', order: 1, done: false },
    { id: 3, title: 'C', status: 'todo', order: 2, done: false }
  ]);
  assert.equal(controller.move(3, 'todo', 0), true);
  assert.deepEqual(column(holder, 'todo'), ['C', 'A', 'B']);
  assert.deepEqual(Array.from(holder.state.tasks).filter(task => task.status === 'todo').map(task => task.order).sort(), [0, 1, 2]);
});

test('move between columns lands at the dropped slot and sets done', () => {
  const { controller, holder } = controllerFor([
    { id: 1, title: 'A', status: 'todo', order: 0, done: false },
    { id: 2, title: 'B', status: 'done', order: 0, done: true },
    { id: 3, title: 'C', status: 'done', order: 1, done: true }
  ]);
  assert.equal(controller.move(1, 'done', 1), true);
  assert.deepEqual(column(holder, 'done'), ['B', 'A', 'C']);
  const moved = holder.state.tasks.find(task => task.id === 1);
  assert.equal(moved.status, 'done');
  assert.equal(moved.done, true);
});

test('move back out of done clears the completed flag', () => {
  const { controller, holder } = controllerFor([
    { id: 1, title: 'A', status: 'done', order: 0, done: true }
  ]);
  assert.equal(controller.move(1, 'todo', 0), true);
  const moved = holder.state.tasks[0];
  assert.equal(moved.status, 'todo');
  assert.equal(moved.done, false);
  assert.equal(moved.order, 0);
});

test('a new task is appended to the end of its column', () => {
  const { controller, holder } = controllerFor([
    { id: 1, title: 'A', status: 'todo', order: 0, done: false },
    { id: 2, title: 'B', status: 'todo', order: 1, done: false }
  ]);
  controller.add({ title: 'C' });
  assert.deepEqual(column(holder, 'todo'), ['A', 'B', 'C']);
});

test('an out of range drop index is clamped instead of breaking the column', () => {
  const { controller, holder } = controllerFor([
    { id: 1, title: 'A', status: 'todo', order: 0, done: false },
    { id: 2, title: 'B', status: 'todo', order: 1, done: false }
  ]);
  assert.equal(controller.move(1, 'todo', 99), true);
  assert.deepEqual(column(holder, 'todo'), ['B', 'A']);
});
