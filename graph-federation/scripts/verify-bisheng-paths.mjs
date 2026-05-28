import { pythonFastapiExtractor } from '../dist/extractors/python/index.js';

const root = process.argv[2] ?? 'D:/test/agent-platform/agent-platform/bisheng';

const result = await pythonFastapiExtractor.extract('bisheng', root, {
  extractors: { enabled: ['python-fastapi'] },
});

const createKb = result.nodes.find(
  (n) =>
    n.type === 'http_route' &&
    String(n.props.path ?? '').includes('agent_kb/tasks/create_knowledge'),
);
const assistant = result.nodes.find(
  (n) => n.type === 'http_route' && n.props.path === '/api/v1/assistant',
);

console.log('create_knowledge route:', createKb?.props.path ?? 'MISSING');
console.log('assistant list route:', assistant?.props.path ?? 'MISSING');
console.log('http_route count:', result.nodes.filter((n) => n.type === 'http_route').length);
