'use strict';

// Bilan autonome, sans téléchargement de bibliothèque, police ni image externe.
function setupReports({getItems, showSavings, allCategories, itemQty, itemTotal, setupStats,
                       euro, todayStr, closeExportMenu, download, showToast}) {
  function breakdown() {
    const rows = new Map(allCategories().map(c => [c.id, {...c, total:0, count:0}]));
    for (const item of getItems()) {
      const row = rows.get(item.category);
      row.count += itemQty(item);
      row.total += itemTotal(item);
    }
    return [...rows.values()].filter(r => r.count).sort((a,b) => b.total - a.total);
  }

  function draw(rows, page, pages, pdf) {
    const stats = setupStats();
    const canvas = document.createElement('canvas');
    const height = pdf ? 1018 : 345 + Math.max(1, rows.length) * 46;
    const scale = Math.min(2, 8192 / height);
    canvas.width = Math.round(720 * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    function rect(x,y,w,h,color) { ctx.fillStyle = color; ctx.fillRect(x,y,w,h); }
    function text(value,x,y,size,color='#f5f7ff',weight=500,align='left',width=500) {
      ctx.font = weight + ' ' + size + 'px system-ui, sans-serif';
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.fillText(value, x, y, width);
    }
    const muted = '#a4b1c6', blue = '#7eb7ff';
    rect(0,0,720,height,'#0c1018');
    text('MiSetupTracker',36,46,19,blue,700);
    text(todayStr(),684,46,16,muted,500,'right');
    text('Valeur totale',36,93,15,muted);
    text(euro(stats.total),36,140,42,'#fff',700,'left',620);
    const figures = [['Possédés',euro(stats.owned),'#65dfa1'],['Souhaités',euro(stats.wish),'#ffcb71'],
      ['Éléments',stats.count,blue]];
    if (showSavings()) figures.push(['Économies',euro(stats.savings),'#65dfa1']);
    const step = 648 / figures.length;
    figures.forEach(([label,value,color], i) => {
      text(label,36 + step*i,188,14,muted);
      text(value,36 + step*i,215,22,color,650,'left',step-12);
    });
    text('Répartition par catégorie',36,270,20,'#fff',650);
    if (!rows.length) text('Aucun composant enregistré',36,314,16,muted);
    rows.forEach((row,i) => {
      const y = 309 + 46*i;
      rect(36,y-14,4,18,row.color);
      text(row.label,54,y,16,'#f5f7ff',550,'left',320);
      text('× ' + row.count,474,y,15,muted,500,'right',88);
      text(euro(row.total),684,y,17,'#fff',600,'right',194);
      rect(54,y+10,630,3,'#212b3c');
      if (stats.total > 0) rect(54,y+10,630 * row.total / stats.total,3,row.color);
    });
    text('Bilan du setup',36,height-25,13,muted);
    if (pages > 1) text(page + ' / ' + pages,684,height-25,13,muted,500,'right');
    return canvas;
  }

  function encode(canvas, format) {
    return new Promise((resolve,reject) => canvas.toBlob(blob => {
      canvas.width = canvas.height = 0;
      if (!blob) reject(new Error('Bilan trop grand. Essaie le format PDF.'));
      else resolve(blob);
    }, format, 0.94));
  }

  // PDF 1.4 : une image JPEG par page A4. Les décalages de la table xref
  // sont comptés en octets, les flux binaires ne sont jamais convertis en texte.
  async function makePdf(rows) {
    const chunks = [];
    const offsets = [0];
    let length = 0;
    function append(value) {
      chunks.push(value);
      length += typeof value === 'string' ? value.length : value.size;
    }
    function begin(n) { offsets[n] = length; append(n + ' 0 obj\n'); }
    function object(n,data) { begin(n); append(data + '\nendobj\n'); }
    append('%PDF-1.4\n');
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    const count = Math.max(1, Math.ceil(rows.length/14));
    const refs = Array.from({length:count}, (_,i) => (3+i*3) + ' 0 R');
    object(2,'<< /Type /Pages /Count ' + count + ' /Kids [' + refs.join(' ') + '] >>');
    for (let i=0; i<count; i++) {
      const n = 3 + i*3;
      const canvas = draw(rows.slice(i*14, (i+1)*14), i+1, count, true);
      const {width,height} = canvas;
      const jpg = await encode(canvas,'image/jpeg');
      object(n,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im ' +
        (n+2) + ' 0 R >> >> /Contents ' + (n+1) + ' 0 R >>');
      const cmd = 'q 595 0 0 842 0 0 cm /Im Do Q\n';
      object(n+1,'<< /Length ' + cmd.length + ' >>\nstream\n' + cmd + 'endstream');
      begin(n+2);
      append('<< /Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /BitsPerComponent 8 /Width ' +
        width + ' /Height ' + height + ' /Filter /DCTDecode /Length ' + jpg.size + ' >>\nstream\n');
      append(jpg);
      append('\nendstream\nendobj\n');
    }
    const xref = length;
    append('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
    for (const offset of offsets.slice(1)) append(String(offset).padStart(10,'0') + ' 00000 n \n');
    append('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(chunks,{type:'application/pdf'});
  }

  for (const [id, ext] of [['exportBilanImgBtn','png'],['exportBilanPdfBtn','pdf']]) {
    const btn = document.getElementById(id);
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      closeExportMenu();
      btn.disabled = true;
      try {
        const rows = breakdown();
        const blob = ext === 'pdf' ? await makePdf(rows) : await encode(draw(rows,1,1,false),'image/png');
        const ok = await download(blob,'bilan-misetuptracker.' + ext,'Bilan ' + ext.toUpperCase(),{[blob.type]:['.' + ext]});
        if (ok) showToast('Bilan exporté');
      } catch (err) { alert('Export impossible. ' + err.message); }
      finally { btn.disabled = false; }
    });
  }
}
