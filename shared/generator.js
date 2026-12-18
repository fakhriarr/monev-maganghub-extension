// Hybrid Monev MagangHub Report Generator (AI API + Rich Offline Fallback)
import { FIXED_KENARI_MODEL } from './storage.js';

const MIN_REQUIRED_CHARS = 105; // Safe margin above MagangHub's 100-character minimum
const MAX_NATURAL_CHARS = 225;
const DAILY_REPORT_CONTEXT = 'Program magang masih berlangsung. Ini adalah laporan untuk satu hari kegiatan, sehingga fokuskan narasi pada aktivitas, pembelajaran, dan kendala di tanggal laporan. Gunakan ungkapan seperti "Mempelajari...", "Memahami...", atau "Mulai memahami..." sesuai kegiatan hari itu. Hindari kesan refleksi akhir magang, rangkuman seluruh program, atau pernyataan bahwa program sudah selesai. Penyelesaian tugas pada hari tersebut boleh dicantumkan jika memang terjadi.';
const DIRECT_REPORT_STYLE = `Tulis dari sudut pandang orang pertama, seperti saya sendiri yang mengisi laporan. Langsung mulai dari kegiatan atau inti kalimat dengan kata kerja aktif. Gunakan kalimat alami dan ejaan bahasa Indonesia yang benar. Jangan menyebut penulis laporan sebagai pengguna, membahas isi catatan, keterbatasan informasi, atau menjelaskan bagaimana teks disusun. ${DAILY_REPORT_CONTEXT}`;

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
function shortenFragment(text, maxChars, minChars = 1) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;
  const slice = cleaned.slice(0, Math.max(0, maxChars));
  const boundary = slice.lastIndexOf(' ');
  const shortened = boundary >= minChars && cleaned[maxChars] !== ' ' ? slice.slice(0, boundary) : slice;
  return shortened.trim().replace(/[\uD800-\uDBFF]$/, '').replace(/[,;:\s]+$/, '');
}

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

  const brief = shortenFragment(cleaned, maxChars - 1, minChars - 1);
  return /[.!?]$/.test(brief) ? brief : `${brief}.`;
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

function normalizeDailyPerspective(text) {
  return String(text || '')
    .replace(/\b(?:selama|sepanjang)\s+(?:(?:menjalani|mengikuti)\s+)?(?:(?:masa|program|kegiatan)\s+)?magang(?:\s+(?:ini|hari ini))?(?:\s+berlangsung)?\b|\bsetelah\s+(?:menyelesaikan|menuntaskan|mengakhiri)\s+(?:(?:program|kegiatan)\s+)?magang\b/gi,
      (phrase) => /^[A-Z]/.test(phrase) ? 'Dalam kegiatan hari ini' : 'dalam kegiatan hari ini')
    .replace(/\bprogram magang(?: ini)? (?:telah|sudah) (?:selesai|berakhir)\b/gi,
      (phrase) => /^[A-Z]/.test(phrase) ? 'Program magang masih berlangsung' : 'program magang masih berlangsung');
}

/**
 * Ensures every field satisfies >= minChars and stays within a natural upper bound.
 */
export function enforceMinLength(
  report,
  topicText,
  minChars = MIN_REQUIRED_CHARS,
  maxChars = MAX_NATURAL_CHARS,
  userNote = ''
) {
  const limit = Math.min(maxChars, MAX_NATURAL_CHARS);
  const minimum = Math.min(minChars, limit);
  const topic = topicText || 'materi kurikulum magang hari ini';
  const note = userNote.replace(/^(?:saya|aku)\s+/i, '').replace(/[.!?]+$/, '');
  const noteContext = topicText ? `${topicText} dan kegiatan ${note}` : `kegiatan ${note}`;

  const padUraian = userNote
    ? ` Saya memperhatikan pelaksanaan ${noteContext} dan hal-hal yang berkaitan dengan masing-masing aktivitas.`
    : ` Seluruh tahapan terkait ${topic} didokumentasikan secara rapi dan disesuaikan dengan target kerja bersama mentor.`;
  const padPembelajaran = userNote
    ? ` Saya juga memahami ${noteContext} serta pentingnya memperhatikan setiap tahapan selama aktivitas berlangsung.`
    : ` Pemahaman mengenai ${topic} ini membantu meningkatkan ketelitian, efisiensi alur kerja, serta kesiapan menghadapi tugas lanjutan.`;
  const padKendala = userNote
    ? ` Dalam ${noteContext}, kondisi pelaksanaan perlu diperhatikan agar hambatan dapat ditangani jika muncul.`
    : ` Langkah mitigasi dilakukan dengan mempelajari dokumentasi referensi serta berdiskusi bersama mentor sehingga pekerjaan tetap berjalan lancar.`;

  const fit = (text, padding) => {
    let cleaned = stripDayOpener(normalizeDailyPerspective(text));
    if (cleaned.length < minimum) {
      cleaned = `${cleaned}${padding}`.trim();
    }
    if (cleaned.length < minimum) {
      cleaned += ' Setiap tahapan perlu diperhatikan untuk memahami proses pelaksanaan kegiatan dan hal-hal yang berkaitan dengan tugas pada hari tersebut.';
    }
    return trimToNaturalMax(cleaned, limit, minimum);
  };

  return {
    uraian: fit(report.uraian, padUraian),
    pembelajaran: fit(report.pembelajaran, padPembelajaran),
    kendala: fit(report.kendala, padKendala)
  };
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
  const note = String(userNote || '').replace(/\s+/g, ' ').trim();
  if (note) {
    const rawActivity = note.replace(/^(?:saya|aku)\s+/i, '').replace(/[.!?]+$/, '') || note;
    const activity = shortenFragment(rawActivity, 150).replace(/[.!?]+$/, '');
    const sentence = activity.charAt(0).toUpperCase() + activity.slice(1) + '.';
    const seed = hashString(`${date}|${topic}|${note}|${dayNumber}`);

    if (topicItem?.topic) {
      const shortTopic = shortenFragment(topic, 70);
      const detailedTopic = topicItem.details ? `${topic} (${topicItem.details})` : topic;
      const curriculum = detailedTopic.length <= 70 ? detailedTopic : shortTopic;
      const shortActivity = shortenFragment(rawActivity, 145 - curriculum.length).replace(/[.!?]+$/, '');
      const uraian = [
        `Mempelajari ${curriculum} untuk memahami konsepnya. Selain itu, saya ${shortActivity}.`,
        `Mendalami materi ${curriculum} sesuai jadwal kurikulum. Saya juga ${shortActivity}.`,
        `Mengulas ${curriculum} dan penerapannya. Selain kegiatan tersebut, saya ${shortActivity}.`
      ];
      const pembelajaran = [
        `Memahami konsep ${shortTopic} dan mendapatkan pengalaman dari kegiatan ${shortActivity}.`,
        `Memperoleh pemahaman mengenai ${shortTopic}, sekaligus meninjau proses kegiatan ${shortActivity}.`,
        `Mendalami materi ${shortTopic} serta memahami hal yang dipelajari dari kegiatan ${shortActivity}.`
      ];
      const kendala = [
        `Perlu meninjau pemahaman mengenai ${shortTopic} dan memperhatikan kondisi kegiatan ${shortActivity}.`,
        `Memperhatikan aspek yang perlu dipahami dari ${shortTopic} serta kondisi pelaksanaan ${shortActivity}.`,
        `Meninjau bagian yang perlu diperhatikan dalam ${shortTopic} dan kegiatan ${shortActivity}.`
      ];
      return {
        ...enforceMinLength({
          uraian: pick(uraian, seed, variation),
          pembelajaran: pick(pembelajaran, seed, variation),
          kendala: pick(kendala, seed, variation)
        }, shortTopic, minChars, MAX_NATURAL_CHARS, shortActivity),
        engine: 'offline',
        topicUsed: topic
      };
    }

    const uraianEnds = [
      ' Menjalani aktivitas tersebut dengan memperhatikan proses pelaksanaan dan hal-hal yang diperlukan selama kegiatan berlangsung.',
      ' Saya menjalani kegiatan tersebut dengan memperhatikan setiap tahapan dan kondisi yang berkaitan langsung dengan pelaksanaannya.',
      ' Melakukan kegiatan tersebut dengan memperhatikan cara pelaksanaan serta hal yang perlu dipahami selama aktivitas berlangsung.'
    ];
    const pembelajaranStarts = [
      `Memahami proses pelaksanaan kegiatan ${activity}, termasuk hal-hal yang perlu diperhatikan agar dapat menjalani aktivitas tersebut dengan baik.`,
      `Memahami kegiatan ${activity} melalui pengalaman langsung, termasuk memperhatikan cara pelaksanaan dan hal yang dapat dipelajari dari aktivitas tersebut.`,
      `Meninjau pengalaman dalam kegiatan ${activity} untuk mengenali proses pelaksanaan dan pengetahuan yang dapat diperoleh dari aktivitas tersebut.`
    ];
    const kendalaStarts = [
      `Selama kegiatan ${activity}, kondisi pelaksanaan perlu diperhatikan agar potensi hambatan yang mungkin muncul dapat ditangani dengan baik.`,
      `Memperhatikan kondisi pelaksanaan kegiatan ${activity} dan hal yang perlu ditinjau kembali apabila terdapat kendala selama aktivitas berlangsung.`,
      `Meninjau kegiatan ${activity} berdasarkan kondisi yang dialami untuk mengetahui apakah terdapat hambatan yang perlu diperhatikan atau ditindaklanjuti.`
    ];
    const report = {
      uraian: `${sentence}${pick(uraianEnds, seed, variation)}`,
      pembelajaran: pick(pembelajaranStarts, seed, variation),
      kendala: pick(kendalaStarts, seed, variation)
    };
    return {
      ...enforceMinLength(report, undefined, minChars, MAX_NATURAL_CHARS, activity),
      engine: 'offline',
      topicUsed: topic
    };
  }

  const details = topicItem?.details ? ` (${topicItem.details})` : '';
  const rolePhrase = internRole ? ` sebagai peserta magang pada posisi ${internRole}` : ' dalam program magang';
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
    ` Setiap langkah pengerjaan dicatat secara terstruktur agar progresnya mudah dievaluasi dan dilanjutkan pada sesi berikutnya.`,
    ` Hasil sementara kemudian diperiksa kembali kesesuaiannya dengan standar kerja instansi sebelum dilaporkan kepada pembimbing.`,
    ` Proses ini juga disertai koordinasi singkat bersama mentor untuk memastikan arah pengerjaan sudah selaras dengan target kurikulum.`,
    ` Seluruh keluaran yang dihasilkan telah dirapikan dan didokumentasikan sebagai bahan evaluasi perkembangan kompetensi.`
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

function buildNotePrompt({ topicItem, date, note, tone, minChars, variation }) {
  const curriculum = topicItem?.topic
    ? `Topik kurikulum yang dipelajari: ${JSON.stringify(topicItem.topic)}\nDetail materi: ${JSON.stringify(topicItem.details || '')}\n`
    : '';
  const sourceInstruction = curriculum
    ? 'Gabungkan topik kurikulum dan aktivitas tambahan menjadi satu laporan harian. Kedua sumber wajib tercermin secara konkret dalam uraian dan pembelajaran. Jika keduanya berkaitan, jelaskan kaitannya secara alami. Jika berbeda, ceritakan sebagai dua aktivitas yang dilakukan tanpa mengarang hubungan di antara keduanya. Pertahankan nama topik kurikulum dan istilah penting dari aktivitas tambahan.'
    : 'Gunakan aktivitas yang diberikan dan pertahankan semua istilah penting serta fakta yang disebutkan.';
  return `Tulis tiga paragraf laporan harian siap pakai berdasarkan informasi berikut.
${date ? `Tanggal laporan: ${formatDateIndonesian(date)}\n` : ''}${curriculum}Aktivitas tambahan hari ini: ${JSON.stringify(note)}

${DIRECT_REPORT_STYLE}
${sourceInstruction}
- uraian: Langsung ceritakan kegiatan belajar dan aktivitas tambahan yang saya lakukan berdasarkan informasi di atas.
- pembelajaran: Tuliskan hal yang saya pahami atau pelajari dari kegiatan tersebut, dengan memanfaatkan topik kurikulum dan aktivitas tambahan jika keduanya tersedia.
- kendala: Tuliskan kendala yang saya alami jika disebutkan. Jika tidak disebutkan, tuliskan aspek yang perlu diperhatikan dalam pembelajaran dan pelaksanaan aktivitas tanpa mengklaim kendala tertentu terjadi.
- Gunakan 1–2 kalimat ringkas, minimal ${minChars} karakter dan maksimal ${MAX_NATURAL_CHARS} karakter per kolom, termasuk spasi. Ringkas detail tanpa menghilangkan inti kegiatan dan kurikulum.
- Gaya bahasa ${tone === 'semi-formal' ? 'semi-formal dan sopan' : 'formal dan luwes'}. ${variation ? 'Variasikan pilihan kata dan susunan kalimat.' : ''}
Balas hanya JSON valid dengan format {"uraian":"...","pembelajaran":"...","kendala":"..."}.`;
}

function buildAIPrompt({
  topicItem,
  date,
  dayNumber,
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
${DAILY_REPORT_CONTEXT}

Data laporan hari ini:
- Tanggal Laporan: ${formattedDate} (${date})
- Posisi/Divisi Magang: ${internRole || 'Peserta Magang'}
- Kategori Kurikulum: ${label}
- Jadwal Materi: ${scheduleInfo}
- Topik Kurikulum Hari Ini: ${topic}
- Detail Materi: ${details}
- Gaya Bahasa: ${tone === 'semi-formal' ? 'Semi-formal, santai tapi sopan seperti log harian kerja' : 'Formal tapi luwes dan natural seperti diketik langsung oleh peserta magang'}
- Sudut Pandang: ${angleHint}

${recentSummaries ? `Riwayat laporan sebelumnya (WAJIB pakai susunan kalimat & gaya pembuka yang berbeda):\n${recentSummaries}\n` : ''}
ATURAN PENULISAN (WAJIB):
1. Hasilkan tepat 3 field dalam format JSON murni: "uraian", "pembelajaran", "kendala".
2. PANJANG WAJIB RINGKAS: setiap field harus minimal 100 karakter dan maksimal ${MAX_NATURAL_CHARS} karakter termasuk spasi. Cukup 1–2 kalimat pendek dan padat.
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

async function callOpenAICompatibleAPI({
  apiKey, baseUrl, model, prompt,
  systemPrompt = `Kamu asisten penulis logbook harian Monev MagangHub. Langsung mulai kalimat dari aktivitas/kata kerja aktif (jangan awali dengan "Hari ini saya..." atau "Pada hari ini..."). Tulis singkat, padat, dan natural (1–2 kalimat per field, maksimal ${MAX_NATURAL_CHARS} karakter termasuk spasi). Balas hanya JSON valid berisi key uraian, pembelajaran, kendala.`
}) {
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
          content: systemPrompt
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

function hasProviderApiKey(settings, provider) {
  return ['kenari', 'gemini', 'openai'].includes(provider) &&
    Boolean(settings[`${provider}ApiKey`]?.trim());
}

function callConfiguredAI(settings, provider, prompt, systemPrompt) {
  if (provider === 'kenari') {
    return callOpenAICompatibleAPI({
      apiKey: settings.kenariApiKey,
      baseUrl: settings.kenariBaseUrl || 'https://kenari.id/v1',
      model: FIXED_KENARI_MODEL,
      prompt,
      systemPrompt
    });
  }
  if (provider === 'gemini') {
    return callGeminiAPI({ apiKey: settings.geminiApiKey, model: settings.geminiModel, prompt });
  }
  return callOpenAICompatibleAPI({
    apiKey: settings.openaiApiKey,
    baseUrl: settings.openaiBaseUrl,
    model: settings.openaiModel,
    prompt,
    systemPrompt
  });
}

function mentionsActivity(uraian, source) {
  const words = (text) => String(text || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const common = new Set(['dan', 'atau', 'yang', 'dengan', 'untuk', 'dari', 'pada', 'saya', 'aku', 'hari', 'ini', 'kegiatan', 'magang', 'tugas', 'ikut', 'melakukan', 'mengerjakan', 'belajar']);
  const noteWords = words(source).filter((word) => word.length >= 2 && !common.has(word));
  const reportWords = words(uraian);
  return noteWords.length === 0 || noteWords.some((word) => reportWords.some((reportWord) =>
    word === reportWord ||
    (word.length >= 4 && reportWord.includes(word)) ||
    (reportWord.length >= 4 && word.includes(reportWord))
  ));
}

function reportFollowsNote(report, note, topic) {
  const commentary = /\b(?:pada|dari|berdasarkan) catatan (?:aktivitas|kegiatan|ini|tersebut|pengguna)\b|\bcatatan (?:ini |tersebut )?(?:tidak|belum) (?:menyebutkan|memuat|menjelaskan|mencantumkan)\b|\bpengguna (?:menyatakan telah|menyebutkan telah|mengatakan telah)\b|\btanpa menambahkan detail\b/gi;
  return mentionsActivity(report?.uraian, note) &&
    (!topic || mentionsActivity(report?.uraian, topic)) &&
    ['uraian', 'pembelajaran', 'kendala'].every((field) => {
      const text = report?.[field];
      if (typeof text !== 'string' || !text.trim()) return false;
      const matches = text.match(commentary) || [];
      return matches.every((phrase) => note.toLowerCase().includes(phrase.toLowerCase()));
    });
}

export async function rewriteMonevField({ settings, topicItem, date, field, action, text, maxLength }) {
  const labels = {
    uraian: 'Uraian aktivitas',
    pembelajaran: 'Pembelajaran yang diperoleh',
    kendala: 'Kendala yang dialami'
  };
  if (!Object.hasOwn(labels, field) || !['expand', 'vary'].includes(action)) {
    throw new Error('Kolom atau tindakan tidak valid.');
  }

  const source = typeof text === 'string' ? text.trim() : '';
  if (!source) throw new Error('Isi kolom terlebih dahulu.');

  const provider = settings.provider || 'gemini';
  if (settings.mode === 'offline' || !hasProviderApiKey(settings, provider)) {
    throw new Error('Kembangkan dan Variasi memerlukan mode Hybrid/AI dengan API Key di Pengaturan.');
  }

  const minLength = action === 'expand' || source.length >= 100 ? 100 : 1;
  const limit = Number.isInteger(maxLength) && maxLength >= 0
    ? Math.min(maxLength, MAX_NATURAL_CHARS)
    : MAX_NATURAL_CHARS;
  if (minLength > limit) throw new Error('Batas karakter kolom tidak memungkinkan teks dikembangkan.');

  const instruction = action === 'expand'
    ? `Kembangkan inti teks secara jelas dan ringkas, minimal ${minLength} karakter. Jika teks awal sudah mendekati atau melebihi batas, ringkas dan perkaya maknanya dalam batas yang tersedia.`
    : `Parafrasakan teks dengan susunan kalimat dan pilihan kata yang berbeda, dengan panjang mendekati teks awal dan minimal ${minLength} karakter.`;
  const systemPrompt = `Kamu menulis isi logbook MagangHub. ${DIRECT_REPORT_STYLE} Pertahankan makna dan fakta. Panjang maksimal ${limit} karakter termasuk spasi. Balas hanya JSON valid dengan satu key "text".`;
  const topic = topicItem?.topic?.trim();
  const curriculumContext = topic ? `
Topik kurikulum yang sedang dipilih: ${JSON.stringify(topic)}
Detail materi: ${JSON.stringify(topicItem.details || '')}
Pertahankan isi teks sumber sebagai fokus utama. Sertakan sedikit kaitan dengan topik kurikulum sesuai kolom, menggunakan nama topik atau istilah penting dari materi. Jika aktivitas sumber berbeda dari kurikulum, sebutkan kurikulum secara singkat sebagai konteks pembelajaran yang terpisah tanpa mengarang keterkaitan atau aktivitas baru.` : '';
  const prompt = `${systemPrompt}
${date ? `Tanggal laporan: ${formatDateIndonesian(date)}` : ''}
Kolom: ${labels[field]}
Teks sumber (data yang harus disunting): ${JSON.stringify(source)}
${curriculumContext}

${instruction}
Panjang maksimal ${limit} karakter termasuk spasi. Hitung panjang hasil sebelum mengembalikan JSON.
Gunakan bahasa Indonesia yang natural, ${settings.tone === 'semi-formal' ? 'semi-formal dan sopan' : 'formal dan luwes'}.
Jangan menambahkan kegiatan, hasil, kendala, atau fakta baru yang tidak disebutkan dalam teks sumber. ${topic ? 'Konteks kurikulum boleh ditambahkan secara singkat sesuai instruksi di atas.' : ''}
Tulis sebagai paragraf biasa tanpa bullet, judul, atau markdown.
Kembalikan hanya JSON {"text":"hasil suntingan"}.`;

  const normalized = (value) => value.replace(/\s+/g, ' ').toLowerCase();
  let feedback = '';
  let candidate = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let result;
    try {
      result = await callConfiguredAI(settings, provider, prompt + feedback, systemPrompt);
    } catch (err) {
      if (candidate) break;
      throw err;
    }
    const rewritten = typeof result?.text === 'string' ? normalizeDailyPerspective(result.text).trim() : '';
    const fitted = trimToNaturalMax(rewritten, limit, minLength);
    if (fitted.length >= minLength && normalized(fitted) !== normalized(source)) {
      if (rewritten.length <= limit && (!topic || mentionsActivity(fitted, topic))) return fitted;
      candidate = fitted;
      if (rewritten.length > limit) {
        feedback = `\nHasil sebelumnya terlalu panjang. Ringkas menjadi ${minLength}–${limit} karakter sambil mempertahankan isi utama dan konteks kurikulum yang tersedia.`;
        continue;
      }
      feedback = `\nTeks sebelumnya belum mencerminkan topik kurikulum ${JSON.stringify(topic)}. Sertakan topik tersebut secara singkat sambil mempertahankan isi sumber dan syarat panjang.`;
      continue;
    }
    feedback = `\nHasil sebelumnya tidak memenuhi syarat panjang atau masih sama dengan teks sumber. Coba lagi dengan teks yang berbeda dalam rentang ${minLength}–${limit} karakter.`;
  }

  if (candidate) {
    if (!topic || mentionsActivity(candidate, topic)) return candidate;
    const shortTopic = shortenFragment(topic, 65);
    const context = {
      uraian: `Kurikulum hari ini membahas ${shortTopic}.`,
      pembelajaran: `Materi ${shortTopic} juga menjadi acuan pembelajaran.`,
      kendala: `Materi ${shortTopic} turut menjadi perhatian.`
    }[field];
    const remaining = limit - context.length - 1;
    if (remaining >= 1) {
      const brief = trimToNaturalMax(candidate, remaining, Math.max(1, minLength - context.length - 1));
      const combined = `${brief}${/[.!?]$/.test(brief) ? '' : '.'} ${context}`;
      if (combined.length >= minLength && combined.length <= limit) return combined;
    }
    return candidate;
  }

  throw new Error('AI belum menghasilkan teks yang sesuai. Silakan coba lagi.');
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
  const minChars = Math.min(MAX_NATURAL_CHARS, Math.max(105, Number(settings.minChars) || MIN_REQUIRED_CHARS));
  const note = String(userNote || '').replace(/\s+/g, ' ').trim();
  const offlineArgs = {
    topicItem, date, dayNumber, variation, userNote: note,
    internRole: settings.internRole, tone: settings.tone, minChars
  };

  const hasApiKey = hasProviderApiKey(settings, provider);

  const shouldTryAI = mode === 'ai' || (mode === 'hybrid' && hasApiKey);

  if (shouldTryAI) {
    if (!hasApiKey) {
      throw new Error('API Key belum diisi. Silakan isi API Key di tab Pengaturan atau ubah mode ke Hybrid/Offline.');
    }

    const prompt = note ? buildNotePrompt({ topicItem, date, note, tone: settings.tone, minChars, variation }) : buildAIPrompt({
      topicItem,
      date,
      dayNumber,
      internRole: settings.internRole,
      tone: settings.tone,
      history,
      variation
    });

    try {
      const systemPrompt = note
        ? `Kamu sedang mengisi laporan harian tentang kegiatanmu sendiri. ${DIRECT_REPORT_STYLE} Gunakan seluruh sumber yang diberikan, termasuk topik kurikulum dan catatan aktivitas jika keduanya tersedia. Pertahankan fakta dan aktivitas. Maksimal ${MAX_NATURAL_CHARS} karakter per kolom termasuk spasi. Balas hanya JSON valid berisi key uraian, pembelajaran, kendala.`
        : undefined;
      const aiResult = await callConfiguredAI(settings, provider, prompt, systemPrompt);
      const fitReport = (report) => enforceMinLength(report || {}, topicItem?.topic, minChars, MAX_NATURAL_CHARS, note);
      let validated = fitReport(aiResult);
      const tooLong = ['uraian', 'pembelajaran', 'kendala'].some((field) =>
        String(aiResult?.[field] || '').length > MAX_NATURAL_CHARS);
      if (tooLong || (note && !reportFollowsNote(validated, note, topicItem?.topic))) {
        const sourceReminder = note
          ? ` Pastikan uraian memuat aktivitas tambahan${topicItem?.topic ? ' dan topik kurikulum' : ''}.`
          : '';
        try {
          const retry = await callConfiguredAI(settings, provider,
            `${prompt}\nRingkas ketiga kolom menjadi ${minChars}–${MAX_NATURAL_CHARS} karakter per kolom termasuk spasi, dari sudut pandang orang pertama.${sourceReminder} Pertahankan inti informasi dan hilangkan komentar tentang penyusunan catatan.`,
            systemPrompt);
          const fittedRetry = fitReport(retry);
          if (!note || reportFollowsNote(fittedRetry, note, topicItem?.topic)) validated = fittedRetry;
        } catch {
          // The first response is already safely shortened and may still be usable.
        }
      }
      if (note && !reportFollowsNote(validated, note, topicItem?.topic)) {
        return {
          ...generateOfflineReport(offlineArgs),
          fallbackReason: 'Narasi AI belum sesuai. Laporan disusun dari kurikulum dan catatan yang tersedia.'
        };
      }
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
      const offline = generateOfflineReport(offlineArgs);
      return {
        ...offline,
        fallbackReason: err.message
      };
    }
  }

  return {
    ...generateOfflineReport(offlineArgs),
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
    const model = FIXED_KENARI_MODEL;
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
