# ncleanpos.com

NClean की website: React, और एक छोटा server जो हर पन्ना पूरा बनाकर भेजता है ताकि Google उसे पढ़ सके.

**पन्नों का text, तस्वीरें, menu, blog और SEO यहाँ नहीं, Super Admin → Website में बदलते हैं.** यहाँ सिर्फ़ design और animation का code है.

## चलाना

Backend की `.env` में `WEBSITE_ENABLED=1` हो, `npm run migrate` और `node scripts/setup-website.js` चल चुके हों. फिर:

```
npm install
npm run dev        # http://localhost:5180
npm test
npm run build      # live के लिए, फिर npm start
```

`.env.example` को `.env` बनाकर `API_URL` में backend का पता दें (पहले से `http://127.0.0.1:5002`).
Demo देखने वालों की requests Super Admin → Website → Demo requests में दिखती हैं.

## कहाँ क्या है

| Folder | काम |
| --- | --- |
| `server.js`, `server/` | पन्ने, robots.txt, sitemap.xml, पुराने पतों के redirect, backend तक demo request और login |
| `src/blocks` | हर block का design |
| `src/pages` | Demo form और email code, login, पुराने trials का dashboard, article, 404 |
| `src/visuals` | पानी और बुलबुले, और चार 3D दृश्य (फ़ोन, van, washing machine, दरवाज़ा). ये code से बनते हैं, photo नहीं हैं |
| `src/styles.css` | सारे रंग और नाप |
| `public/images` | Logo, दृश्यों की पहली तस्वीर, और link share करने पर दिखने वाली तस्वीर |

## नया तरह का block जोड़ना

1. `laundry-backend/src/config/website-blocks.js` में उसका नाम और fields लिखें. Super Admin का form इसी से अपने-आप बनता है.
2. `src/blocks/Blocks.jsx` में उसका design लिखें.

Server पर डालने के steps: `deploy/ncleanpos.com/STEPS.md`.
