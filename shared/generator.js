// Hybrid Monev MagangHub Report Generator (AI API + Rich Offline Fallback)

const MIN_REQUIRED_CHARS = 105; // Safe margin above MagangHub's 100-character minimum
const MAX_NATURAL_CHARS = 255; // Keeps each field concise and human-like (~18-35 words)

function hashString(str) {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function pick(arr, seed, offset = 0) {
  return arr[(seed + offset) % arr.length];
}

function formatDateIndonesian(isoDate) {
  try {
    const d = new Date(`${isoDate}T00:00:00`);
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(d);
  } catch {
    return isoDate;
  }
}

/**
 * Trims overly verbose AI output cleanly at a sentence (or clause) boundary
 * while preserving the >= minChars floor so reports stay concise and natural.
 */
function trimToNaturalMax(text, maxChars, minChars) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;

  const sentences = cleaned.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) || [cleaned];
  let acc = '';
  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;
    const candidate = acc ? `${acc} ${sentence}` : sentence;
    if (candidate.length <= maxChars) {
      acc = candidate;
    } else {
      break;
    }
  }

  if (acc.length >= minChars) {
    return acc;
  }

  // First sentence alone exceeded maxChars: try cutting at a natural clause boundary
  const slice = cleaned.slice(0, maxChars);
  const clauseIdx = Math.max(slice.lastIndexOf('; '), slice.lastIndexOf(', '));
  if (clauseIdx >= minChars) {
    const trimmed = slice.slice(0, clauseIdx).trim().replace(/[,;:\s]+$/, '');
    return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
  }

  return cleaned;
}

/**
 * Strips repetitive "Hari ini saya..." / "Pada hari ini..." openings so sentences
 * start directly with the activity or core point.
 */
function stripDayOpener(text) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  const stripped = cleaned.replace(
    /^(?:pada\s+)?hari\s+ini,?\s+(?:saya\s+)?(?:telah\s+|sudah\s+|sedang\s+)?/i,
    ''
  );
  if (!stripped || stripped === cleaned || stripped.length < 40) {
    return cleaned;
  }
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

/**
 * Ensures every field satisfies >= minChars and stays within a natural upper bound.
 */
export function enforceMinLength(
  report,
  topicText,
  minChars = MIN_REQUIRED_CHARS,
  maxChars = MAX_NATURAL_CHARS
) {
  const topic = topicText || 'materi kurikulum magang hari ini';

  const padUraian = ` Seluruh tahapan terkait ${topic} didokumentasikan secara rapi dan disesuaikan dengan target kerja bersama mentor.`;
  const padPembelajaran = ` Pemahaman mengenai ${topic} ini membantu meningkatkan ketelitian, efisiensi alur kerja, serta kesiapan menghadapi tugas lanjutan.`;
  const padKendala = ` Langkah mitigasi dilakukan dengan mempelajari dokumentasi referensi serta berdiskusi bersama mentor sehingga pekerjaan tetap berjalan lancar.`;

  let uraian = trimToNaturalMax(stripDayOpener(report.uraian || ''), maxChars, minChars);
  let pembelajaran = trimToNaturalMax(stripDayOpener(report.pembelajaran || ''), maxChars, minChars);
  let kendala = trimToNaturalMax(stripDayOpener(report.kendala || ''), maxChars, minChars);

  if (uraian.length < minChars) uraian = `${uraian}${padUraian}`.trim();
  if (pembelajaran.length < minChars) pembelajaran = `${pembelajaran}${padPembelajaran}`.trim();
  if (kendala.length < minChars) kendala = `${kendala}${padKendala}`.trim();

  return { uraian, pembelajaran, kendala };
}

/**
 * Rich Offline Local Generator — zero API key, varied per date, topic, and variation index.
 */
export function generateOfflineReport({
  topicItem,
  date,
  dayNumber = 1,
  variation = 0,
  userNote = '',
  internRole = '',
  tone = 'formal',
  minChars = MIN_REQUIRED_CHARS
}) {
  const topic = topicItem?.topic || 'pelaksanaan tugas operasional dan pembelajaran kurikulum magang';
  const details = topicItem?.details ? ` (${topicItem.details})` : '';
  const rolePhrase = internRole ? ` sebagai peserta magang pada posisi ${internRole}` : ' dalam program magang';
  const notePhrase = userNote ? ` Selain itu, dilakukan pula ${userNote.trim().replace(/\.$/, '')}.` : '';
  const baseKey = `${date}|${topic}|${variation}|${dayNumber}`;
  const pickSalted = (arr, salt) => {
    const idx = (hashString(`${baseKey}|${salt}`) + dayNumber + variation) % arr.length;
    return arr[idx];
  };

  const phases = [
    'tahap pendalaman materi dan pemetaan kebutuhan',
    'tahap implementasi praktik dan pengerjaan tugas harian',
    'tahap pengujian, peninjauan ulang, serta perbaikan hasil kerja',
    'tahap penyusunan dokumentasi dan sinkronisasi progres bersama tim',
    'tahap eksplorasi studi kasus dan optimalisasi hasil pengerjaan'
  ];
  const currentPhase = phases[(dayNumber + variation + hashString(date)) % phases.length];

  const uraianOpenersFormal = [
    `Melaksanakan kegiatan yang berfokus pada ${topic}${details}${rolePhrase} dengan penekanan pada ${currentPhase}.`,
    `Mengerjakan dan mendalami materi ${topic}${details}, khususnya pada ${currentPhase}.`,
    `Menyelesaikan rangkaian tugas terkait ${topic}${details} sesuai kurikulum, diawali dari ${currentPhase}.`,
    `Mendalami serta mempraktikkan ruang lingkup ${topic}${details} pada ${currentPhase} bersama arahan mentor.`,
    `Menjalankan tahapan pembelajaran pada topik ${topic}${details} melalui ${currentPhase}.`
  ];

  const uraianOpenersSemi = [
    `Mengerjakan tugas magang dengan fokus utama pada ${topic}${details}, khususnya di ${currentPhase}.`,
    `Mempelajari dan mempraktikkan materi ${topic}${details}, dimulai dari ${currentPhase} hingga pengecekan hasil.`,
    `Mendalami sekaligus menerapkan ${topic}${details}${rolePhrase} pada ${currentPhase}.`,
    `Melanjutkan progres terkait ${topic}${details} yang mencakup ${currentPhase} bersama arahan mentor.`
  ];

  const uraianClosers = [
    ` Setiap langkah pengerjaan dicatat secara terstruktur agar progresnya mudah dievaluasi dan dilanjutkan pada sesi berikutnya.${notePhrase}`,
    ` Hasil sementara kemudian diperiksa kembali kesesuaiannya dengan standar kerja instansi sebelum dilaporkan kepada pembimbing.${notePhrase}`,
    ` Proses ini juga disertai koordinasi singkat bersama mentor untuk memastikan arah pengerjaan sudah selaras dengan target kurikulum.${notePhrase}`,
    ` Seluruh keluaran yang dihasilkan telah dirapikan dan didokumentasikan sebagai bahan evaluasi perkembangan kompetensi.${notePhrase}`
  ];

  const pembelajaranStarts = [
    `Memperoleh pemahaman lebih mendalam mengenai ${topic}, termasuk alur kerja praktis dan penerapannya secara langsung di lingkungan kerja.`,
    `Mempelajari cara menghubungkan teori ${topic} dengan kebutuhan operasional nyata yang ditemui saat praktik.`,
    `Memahami pentingnya ketelitian dalam menganalisis detail pekerjaan pada topik ${topic} serta menyusun langkah penyelesaian secara sistematis.`,
    `Mendapatkan wawasan baru dari materi ${topic} mengenai standar kualitas kerja, manajemen waktu, dan cara mengevaluasi hasil secara objektif.`,
    `Semakin memahami penerapan praktis dari ${topic}, termasuk cara menentukan prioritas tugas dan menjaga konsistensi hasil pengerjaan.`
  ];

  const pembelajaranEnds = [
    ` Pengalaman ini memperkuat kesiapan saya dalam menangani skenario kerja yang lebih kompleks di hari-hari berikutnya.`,
    ` Selain aspek teknis, saya juga melatih kemampuan komunikasi yang efektif saat mengonfirmasi detail pekerjaan dengan pembimbing.`,
    ` Pengetahuan tersebut menjadi bekal penting untuk meningkatkan kecepatan sekaligus akurasi pengerjaan tugas selanjutnya.`,
    ` Pendekatan terstruktur yang dipelajari hari ini membantu saya mengurangi potensi kesalahan berulang pada tahapan berikutnya.`
  ];

  const kendalaStarts = [
    `Kendala yang dihadapi saat mengerjakan ${topic} adalah penyesuaian awal terhadap detail kebutuhan dan struktur kerja yang cukup spesifik sehingga memerlukan waktu analisis ekstra.`,
    `Dalam pelaksanaan aktivitas terkait ${topic}, sempat ditemui hambatan berupa perbedaan detail antara pemahaman awal dengan kondisi praktik di lapangan.`,
    `Tantangan utama hari ini saat mendalami ${topic} terletak pada pengelolaan beberapa detail teknis secara bersamaan agar hasil tetap rapi dan sesuai target waktu.`,
    `Saat menjalankan tahapan pada topik ${topic}, terdapat beberapa bagian yang membutuhkan verifikasi tambahan karena memerlukan ketelitian tinggi dan referensi yang tepat.`,
    `Hambatan yang dialami pada kegiatan ${topic} adalah perlunya adaptasi terhadap alur kerja dan standar dokumentasi yang berlaku agar tidak terjadi kekeliruan.`
  ];

  const kendalaSolutions = [
    ` Kendala tersebut dapat diatasi dengan menelaah kembali referensi kurikulum, melakukan pengecekan bertahap, serta berkonsultasi singkat dengan mentor hingga solusi ditemukan.`,
    ` Untuk mengatasinya, saya memecah pekerjaan menjadi bagian-bagian kecil yang lebih terukur dan meminta arahan pembimbing sehingga target harian tetap tercapai.`,
    ` Solusi yang diterapkan adalah melakukan evaluasi mandiri secara cermat dan membandingkan hasil dengan contoh acuan, sehingga hambatan terselesaikan dengan baik.`,
    ` Dengan melakukan pencatatan poin-poin penting dan berdiskusi bersama tim, kendala tersebut berhasil ditangani tanpa menghambat jadwal pengerjaan berikutnya.`
  ];

  const openerPool = tone === 'semi-formal' ? uraianOpenersSemi : uraianOpenersFormal;

  const rawReport = {
    uraian: `${pickSalted(openerPool, 'u-open')}${pickSalted(uraianClosers, 'u-close')}`,
    pembelajaran: `${pickSalted(pembelajaranStarts, 'p-start')}${pickSalted(pembelajaranEnds, 'p-end')}`,
    kendala: `${pickSalted(kendalaStarts, 'k-start')}${pickSalted(kendalaSolutions, 'k-sol')}`
  };

  return {
    ...enforceMinLength(rawReport, topic, minChars),
    engine: 'offline',
    topicUsed: topic
  };
}

function buildAIPrompt({
  topicItem,
  date,
  dayNumber,
  userNote,
  internRole,
  tone,
  history = [],
  variation = 0
}) {
  const topic = topicItem?.topic || 'Aktivitas harian magang sesuai kurikulum';
  const details = topicItem?.details || '-';
  const label = topicItem?.label || 'Kurikulum Magang';
  const formattedDate = formatDateIndonesian(date);
  const scheduleInfo =
    topicItem?.startDate && topicItem?.endDate
      ? `${topicItem.startDate} s/d ${topicItem.endDate}`
      : '-';

  const recentSummaries = history
    .slice(0, 4)
    .map((h, i) => `- (${h.date}) [${h.topic}]: ${h.uraian.slice(0, 90)}...`)
    .join('\n');

  const variationHints = [
    'Fokuskan narasi pada pelaksanaan praktis dan hasil konkret yang dicapai.',
    'Fokuskan narasi pada eksplorasi teknis, analisis kebutuhan, dan kolaborasi dengan mentor.',
    'Fokuskan narasi pada pengujian, evaluasi kualitas pekerjaan, dan penyempurnaan detail.',
    'Fokuskan narasi pada dokumentasi progres, problem solving, dan peningkatan efisiensi kerja.'
  ];
  const angleHint = variationHints[variation % variationHints.length];

  return `Kamu adalah mahasiswa/peserta magang di Indonesia yang sedang mengisi laporan harian Monitoring & Evaluasi (Monev) MagangHub Kemnaker.

Data laporan hari ini:
- Tanggal Laporan: ${formattedDate} (${date})
- Posisi/Divisi Magang: ${internRole || 'Peserta Magang'}
- Kategori Kurikulum: ${label}
- Jadwal Materi: ${scheduleInfo}
- Topik Kurikulum Hari Ini: ${topic}
- Detail Materi: ${details}
- Catatan Tambahan: ${userNote || 'Tidak ada'}
- Gaya Bahasa: ${tone === 'semi-formal' ? 'Semi-formal, santai tapi sopan seperti log harian kerja' : 'Formal tapi luwes dan natural seperti diketik langsung oleh peserta magang'}
- Sudut Pandang: ${angleHint}

${recentSummaries ? `Riwayat laporan sebelumnya (WAJIB pakai susunan kalimat & gaya pembuka yang berbeda):\n${recentSummaries}\n` : ''}
ATURAN PENULISAN (WAJIB):
1. Hasilkan tepat 3 field dalam format JSON murni: "uraian", "pembelajaran", "kendala".
2. PANJANG WAJIB RINGKAS: setiap field harus **18–30 kata** (sekitar **120–220 karakter**, MAKSIMAL 245 karakter). Cukup **1–2 kalimat pendek yang padat**; DILARANG menulis panjang lebih dari 2 kalimat atau seperti esai (jangan sampai tembus 250 karakter).
3. Tulis sebagai paragraf biasa tanpa bullet points dan tanpa markdown.
4. Buat senatural mungkin seperti logbook kerja yang ditulis langsung oleh manusia, tetap sopan dan layak dibaca mentor/pembimbing:
   - WAJIB langsung masuk ke aktivitas/inti kalimat dengan kata kerja aktif (misal "Mempelajari...", "Mengerjakan...", "Menyusun...", "Mengecek...", "Mengulas...", "Memahami...", "Sempat kesulitan...").
   - DILARANG mengawali kalimat dengan "Hari ini saya...", "Pada hari ini...", "Saya hari ini...", "Kegiatan hari ini...", atau "Aktivitas hari ini..." — langsung tuliskan kegiatannya saja.
   - DILARANG memakai pembuka atau kata sambung klise khas AI seperti: "Dari materi ini, saya memahami bahwa...", "Melalui kegiatan ini, saya belajar bahwa...", "Untuk memperjelasnya,...", "Untuk mengatasinya,...", "sebagai bahan evaluasi", "menjaga mutu proses dan produk", "pencegahan cacat", "selaku peserta magang".
   - Variasikan struktur antar kolom supaya tidak terasa seperti template.
   - Boleh memakai istilah kerja yang memang umum dipakai di dunia kerja Indonesia (seperti bug, alur kerja, dokumentasi, catatan, mentor, tim).
5. JANGAN menyebut "pada hari pertama", "hari ke-1", "hari ke-X", atau menyebut jumlah materi kurikulum.
6. Pada "kendala", ceritakan hambatan kecil yang benar-benar wajar dialami saat mengerjakan/mempelajari topik ini, lalu sebutkan cara santai dan realistis mengatasinya tanpa terdengar menggurui.

Contoh gaya tulisan yang natural (JANGAN disalin mentah, jadikan patokan gaya bahasanya saja):
- uraian: "Mempelajari konsep dasar QA dan alur SDLC, lalu mencatat peran QA di tiap tahap pengembangan supaya lebih mudah dipahami saat mulai masuk ke praktik."
- pembelajaran: "Memahami bahwa peran QA tidak hanya mengecek aplikasi saat sudah jadi, tapi sudah dilibatkan sejak awal perencanaan agar potensi bug bisa dicegah lebih cepat."
- kendala: "Sempat bingung membedakan batas tugas antara QA dan tester karena istilahnya sering dipakai bergantian, jadi membaca ulang beberapa contoh kasus dan mencocokkannya dengan catatan materi."

Kembalikan HANYA objek JSON valid:
{
  "uraian": "...",
  "pembelajaran": "...",
  "kendala": "..."
}`;
}

function parseJsonFromLLM(text) {
  const cleaned = String(text || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
    }
    throw new Error('Respons AI tidak berformat JSON valid.');
  }
}

async function callGeminiAPI({ apiKey, model, prompt }) {
  const safeModel = (model || 'gemini-2.5-flash').trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(safeModel)}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.75,
        responseMimeType: 'application/json'
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Gemini API error (${response.status}): ${errText.slice(0, 180)}`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini API tidak mengembalikan teks.');
  }
  return parseJsonFromLLM(text);
}

async function callOpenAICompatibleAPI({ apiKey, baseUrl, model, prompt }) {
  const normalizedBase = (baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const url = `${normalizedBase}/chat/completions`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.trim()}`
    },
    body: JSON.stringify({
      model: (model || 'gpt-4o-mini').trim(),
      temperature: 0.75,
      messages: [
        {
          role: 'system',
          content: 'Kamu asisten penulis logbook harian Monev MagangHub. Langsung mulai kalimat dari aktivitas/kata kerja aktif (jangan awali dengan "Hari ini saya..." atau "Pada hari ini..."). Tulis singkat, padat, dan natural (18–30 kata per field, 1–2 kalimat, maksimal 245 karakter). Balas hanya JSON valid berisi key uraian, pembelajaran, kendala.'
        },
        { role: 'user', content: prompt }
      ]
    })
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`OpenAI API error (${response.status}): ${errText.slice(0, 180)}`);
  }

  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) {
    throw new Error('OpenAI API tidak mengembalikan teks.');
  }
  return parseJsonFromLLM(text);
}

/**
 * Main hybrid generator entrypoint.
 */
export async function generateMonevReport({
  settings,
  topicItem,
  date,
  dayNumber = 1,
  variation = 0,
  userNote = '',
  history = []
}) {
  const mode = settings.mode || 'hybrid';
  const provider = settings.provider || 'gemini';
  const minChars = Math.max(105, Number(settings.minChars) || MIN_REQUIRED_CHARS);

  const hasApiKey =
    (provider === 'kenari' && Boolean(settings.kenariApiKey?.trim())) ||
    (provider === 'gemini' && Boolean(settings.geminiApiKey?.trim())) ||
    (provider === 'openai' && Boolean(settings.openaiApiKey?.trim()));

  const shouldTryAI = mode === 'ai' || (mode === 'hybrid' && hasApiKey);

  if (shouldTryAI) {
    if (!hasApiKey) {
      throw new Error('API Key belum diisi. Silakan isi API Key di tab Pengaturan atau ubah mode ke Hybrid/Offline.');
    }

    const prompt = buildAIPrompt({
      topicItem,
      date,
      dayNumber,
      userNote,
      internRole: settings.internRole,
      tone: settings.tone,
      history,
      variation
    });

    try {
      let aiResult;
      if (provider === 'kenari') {
        aiResult = await callOpenAICompatibleAPI({
          apiKey: settings.kenariApiKey,
          baseUrl: settings.kenariBaseUrl || 'https://kenari.id/v1',
          model: settings.kenariModel || 'deepseek-v4-1-flash',
          prompt
        });
      } else if (provider === 'gemini') {
        aiResult = await callGeminiAPI({
          apiKey: settings.geminiApiKey,
          model: settings.geminiModel,
          prompt
        });
      } else {
        aiResult = await callOpenAICompatibleAPI({
          apiKey: settings.openaiApiKey,
          baseUrl: settings.openaiBaseUrl,
          model: settings.openaiModel,
          prompt
        });
      }

      const validated = enforceMinLength(aiResult, topicItem?.topic, minChars);
      return {
        ...validated,
        engine:
          provider === 'kenari'
            ? 'ai-kenari'
            : provider === 'gemini'
              ? 'ai-gemini'
              : 'ai-openai',
        topicUsed: topicItem?.topic || 'Kurikulum Harian',
        fallbackReason: null
      };
    } catch (err) {
      if (mode === 'ai') {
        throw err;
      }
      // Hybrid mode: seamlessly fall back to offline engine and include notice
      const offline = generateOfflineReport({
        topicItem,
        date,
        dayNumber,
        variation,
        userNote,
        internRole: settings.internRole,
        tone: settings.tone,
        minChars
      });
      return {
        ...offline,
        fallbackReason: err.message
      };
    }
  }

  return {
    ...generateOfflineReport({
      topicItem,
      date,
      dayNumber,
      variation,
      userNote,
      internRole: settings.internRole,
      tone: settings.tone,
      minChars
    }),
    fallbackReason: null
  };
}

export async function testAIConnection(settings) {
  const provider = settings.provider || 'kenari';
  const testPrompt = 'Balas hanya JSON valid: {"uraian":"ok","pembelajaran":"ok","kendala":"ok"}';

  if (provider === 'kenari') {
    if (!settings.kenariApiKey?.trim()) {
      throw new Error('Kenari API Key (kn-...) belum diisi.');
    }
    const model = settings.kenariModel || 'deepseek-v4-1-flash';
    await callOpenAICompatibleAPI({
      apiKey: settings.kenariApiKey,
      baseUrl: settings.kenariBaseUrl || 'https://kenari.id/v1',
      model,
      prompt: testPrompt
    });
    return { ok: true, provider: 'Kenari AI', model };
  }

  if (provider === 'gemini') {
    if (!settings.geminiApiKey?.trim()) {
      throw new Error('Gemini API Key belum diisi.');
    }
    await callGeminiAPI({
      apiKey: settings.geminiApiKey,
      model: settings.geminiModel,
      prompt: testPrompt
    });
    return { ok: true, provider: 'Gemini', model: settings.geminiModel };
  }

  if (!settings.openaiApiKey?.trim()) {
    throw new Error('OpenAI API Key belum diisi.');
  }
  await callOpenAICompatibleAPI({
    apiKey: settings.openaiApiKey,
    baseUrl: settings.openaiBaseUrl,
    model: settings.openaiModel,
    prompt: testPrompt
  });
  return { ok: true, provider: 'OpenAI Compatible', model: settings.openaiModel };
}
