// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { findWorkspaceRoot } from '../scripts/lib/core/workspace.mjs';
import { removeDir, tempDir, writeFiles } from './helpers/fixtures.mjs';

test('the nearest ancestor with a .asdm directory is the workspace root', () => {
  const root = tempDir();
  try {
    writeFiles(root, { '.asdm/placeholder': '' });
    const start = join(root, 'a', 'b');
    writeFiles(start, { 'file.txt': '' });
    assert.equal(findWorkspaceRoot(start), root);
    assert.equal(findWorkspaceRoot(root), root);
  } finally {
    removeDir(root);
  }
});

test('without the marker the git top-level directory is used', () => {
  const root = findWorkspaceRoot('/some/where/project', { hasMarker: () => false, gitRoot: (start) => `/git-top-of-${start.split('/').pop()}` });
  assert.equal(root, '/git-top-of-project');
});

test('without the marker and without a repository the start directory is used', () => {
  assert.equal(findWorkspaceRoot('/some/where/project', { hasMarker: () => false, gitRoot: () => null }), '/some/where/project');
});
