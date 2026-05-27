import { describe, it, expect } from 'vitest';
import { normalizePath } from '../src/linker/normalize-path.js';

describe('normalizePath', () => {
  it('strips trailing slash and replaces path params', () => {
    expect(normalizePath('/api/v1/orders/{id}/')).toBe('/api/v1/orders/:id');
  });

  it('replaces named path params with :id', () => {
    expect(normalizePath('/api/v1/orders/{order_id}/cancel')).toBe('/api/v1/orders/:id/cancel');
  });

  it('leaves paths without params unchanged', () => {
    expect(normalizePath('/api/v1/refund')).toBe('/api/v1/refund');
  });
});
