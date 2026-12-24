const { renderTagsHtml } = require('../../src/services/print.service');

const tag = (name, service) => ({ brand: 'N CLEAN', name, index: 1, seq: '1/1', service, tagNumber: 'TST-1-001', orderNumber: '1', branch: 'TST' });
const line = (name, service, size) => /<div class="name"[^>]*>.*<\/div>/.exec(renderTagsHtml([tag(name, service)], {}, { size }))[0];
const pt = (html) => Number(/font-size:([\d.]+)pt/.exec(html)?.[1] ?? 8);

describe('The garment line of a tag', () => {
  test('keeps its normal size when it fits', () => {
    expect(line('Shirt', 'Wash & Iron', '50x30')).toBe('<div class="name">SHIRT - 01 <span class="svc">WASH &amp; IRON</span></div>');
    expect(line('Window Curtain', 'Steam Ironing', 'a4')).not.toContain('font-size');
  });

  test('gets smaller when garment and service are too long for the label, down to 6 pt', () => {
    const curtain = pt(line('Window Curtain', 'Wash & Iron', '50x30'));
    expect(curtain).toBeLessThan(8);
    expect(curtain).toBeGreaterThan(7);
    expect(pt(line('Window Curtain', 'Steam Ironing', '50x30'))).toBeLessThan(curtain);
    expect(pt(line('Hand embroidered wedding sherwani with dupatta', 'Dry Cleaning', '50x25'))).toBe(6);
  });

  test('a garment without a service has no service on its line', () => {
    expect(line('Shirt', '', '50x25')).toBe('<div class="name">SHIRT - 01</div>');
  });
});
