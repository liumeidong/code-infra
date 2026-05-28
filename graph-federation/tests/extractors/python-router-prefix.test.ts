import { describe, it, expect } from 'vitest';
import { buildRouterPrefixIndex, combineRoutePath } from '../../src/extractors/python/router-prefix.js';

describe('router-prefix', () => {
  it('combineRoutePath joins segments', () => {
    expect(combineRoutePath('/api/v1', '/agent_kb', '/tasks')).toBe(
      '/api/v1/agent_kb/tasks',
    );
  });

  it('resolve merges parent and child router prefixes via include_router', () => {
    const index = buildRouterPrefixIndex([
      {
        relPath: 'api/v1/agent_kb.py',
        content: `router = APIRouter(prefix='/agent_kb')`,
      },
      {
        relPath: 'api/router.py',
        content: `from api.v1.agent_kb import router as agent_kb_router
router = APIRouter(prefix='/api/v1')
router.include_router(agent_kb_router)`,
      },
    ]);

    expect(index.resolve('api/v1/agent_kb.py', 'router')).toBe('/api/v1/agent_kb');
    expect(index.resolve('api/router.py', 'router')).toBe('/api/v1');
  });

  it('resolves bisheng-style module paths against api subtree files', () => {
    const index = buildRouterPrefixIndex([
      {
        relPath: 'v1/agent_kb.py',
        content: `router = APIRouter(prefix='/agent_kb')`,
      },
      {
        relPath: 'router.py',
        content: `from bisheng.api.v1.agent_kb import router as agent_kb_router
router = APIRouter(prefix='/api/v1')
router.include_router(agent_kb_router)`,
      },
    ]);

    expect(index.resolve('v1/agent_kb.py', 'router')).toBe('/api/v1/agent_kb');
  });

  it('resolves package __init__ re-exports used by bisheng api/router.py', () => {
    const index = buildRouterPrefixIndex([
      {
        relPath: 'v1/agent_kb.py',
        content: `router = APIRouter(prefix='/agent_kb')`,
      },
      {
        relPath: 'v1/__init__.py',
        content: `from bisheng.api.v1.agent_kb import router as agent_kb_router`,
      },
      {
        relPath: 'router.py',
        content: `from bisheng.api.v1 import (agent_kb_router)
router = APIRouter(prefix='/api/v1')
router.include_router(agent_kb_router)`,
      },
    ]);

    expect(index.resolve('v1/agent_kb.py', 'router')).toBe('/api/v1/agent_kb');
  });
});
