import React from 'react';
import { A, usePage } from '../lib/context.jsx';
import { T } from '../lib/text.js';
import { Garment } from '../components/Icons.jsx';

export default function NotFound() {
  const { lang } = usePage(); const t = T[lang];
  return (
    <section className="wrap missing">
      <Garment icon="shirt" size={110} />
      <h1>{t.notFound}</h1><p>{t.notFoundText}</p>
      <div className="buttons"><A className="btn btn-green" href="/">{t.goHome}</A><A className="btn btn-line" href="/blog">{t.seeBlog}</A></div>
    </section>
  );
}
