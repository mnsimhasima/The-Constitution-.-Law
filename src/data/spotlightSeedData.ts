import type { DailySpotlightRecord, SpotlightFrameRecord } from '../types/backend';

export function formatLocalDateIso(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function createSeededSampleSpotlight(dateIso = formatLocalDateIso()): DailySpotlightRecord {
  const nowIso = new Date().toISOString();
  const spotlightId = 'spotlight-article-21-sample';

  const frames: SpotlightFrameRecord[] = [
    {
      id: `${spotlightId}-f1-overview`,
      spotlightId,
      frameOrder: 1,
      frameType: 'overview',
      kicker: 'Opening Spotlight · Article 21',
      title: 'Right to Life, Personal Liberty & Digital Dignity',
      bodyText:
        'Explore today’s spotlight in full-screen chapters. Scroll vertically to watch the CMS briefing video, study the deep constitutional definition, read the actual Article 21 text, review today’s real-world action plan, and finish with Dr. B. R. Ambedkar’s constitutional call to action.',
      actionDoNow: '',
      actionCanDo: '',
      actionWillDo: '',
      currentContext: '',
      mediaUrl: '/media/sample-spotlight-intro.mp4',
      mediaMimeType: 'video/mp4',
      audioUrl: '/api/spotlights/media/sample-audio-overview.wav',
      durationSec: 45,
      versionNumber: 1,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `${spotlightId}-f2-video`,
      spotlightId,
      frameOrder: 2,
      frameType: 'video',
      kicker: 'CMS Spotlight Video 01',
      title: 'Visual Brief: Why Article 21 Protects Every Citizen Daily',
      bodyText:
        'A quick visual primer uploaded through the Backend CMS Spotlight Studio showing how constitutional guarantees translate into everyday protection for life, dignity, and privacy.',
      actionDoNow: '',
      actionCanDo: '',
      actionWillDo: '',
      currentContext: '',
      mediaUrl: '/media/sample-spotlight-intro.mp4',
      mediaMimeType: 'video/mp4',
      audioUrl: '',
      durationSec: 2,
      versionNumber: 1,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `${spotlightId}-f3-long-def`,
      spotlightId,
      frameOrder: 3,
      frameType: 'long_definition',
      kicker: 'Long Definition & Deep Constitutional Meaning',
      title: 'What Article 21 Really Guarantees Beyond Mere Survival',
      bodyText:
        'Article 21 is the living heart of India’s Fundamental Rights jurisprudence. Although framed in just twenty words, the Supreme Court expanded it over five decades—beginning with Maneka Gandhi v. Union of India (1978) and culminating in Justice K. S. Puttaswamy v. Union of India (2017)—to establish that "life" means far more than mere physical existence.\n\n1. Procedural Fairness & Due Process: Any law that restricts liberty must be fair, just, and reasonable—never arbitrary, oppressive, or secret.\n\n2. Right to Human Dignity & Livelihood: Article 21 protects shelter, clean drinking water, unpolluted air, emergency medical care, and the opportunity to earn an honest livelihood.\n\n3. Fundamental Right to Privacy & Informational Self-Determination: Every citizen has constitutional protection over personal data, communications, family choices, and freedom from unlawful digital surveillance.\n\n4. Speedy Trial & Legal Aid: Unreasonable delay in justice violates personal liberty; free legal representation is part of a fair constitutional trial.',
      actionDoNow: '',
      actionCanDo: '',
      actionWillDo: '',
      currentContext: '',
      mediaUrl: '',
      mediaMimeType: '',
      audioUrl: '/api/spotlights/media/sample-audio-definition.wav',
      durationSec: 120,
      versionNumber: 1,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `${spotlightId}-f4-actual-article`,
      spotlightId,
      frameOrder: 4,
      frameType: 'actual_article',
      kicker: 'Actual Constitutional Text · Part III',
      title: 'Article 21 — Protection of Life and Personal Liberty',
      bodyText:
        '“No person shall be deprived of his life or personal liberty except according to procedure established by law.”\n\n— The Constitution of India, Part III (Fundamental Rights), Article 21.\n\nNote: Unlike clauses restricted solely to citizens, Article 21 uses the word “person”, extending protection to every human being within the territory of India.',
      actionDoNow: '',
      actionCanDo: '',
      actionWillDo: '',
      currentContext: '',
      mediaUrl: '',
      mediaMimeType: '',
      audioUrl: '/api/spotlights/media/sample-audio-article.wav',
      durationSec: 40,
      versionNumber: 1,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `${spotlightId}-f5-current-situation`,
      spotlightId,
      frameOrder: 5,
      frameType: 'current_situation',
      kicker: 'Current Situation & Civic Action Guide',
      title: 'How Article 21 Helps Us in Today’s World',
      bodyText:
        'Constitutional literacy turns abstract rights into everyday protection in workplaces, hospitals, digital platforms, and public institutions.',
      currentContext:
        'In today’s digital and urban society, citizens face unverified data harvesting, automated profiling, delayed administrative remedies, unsafe working conditions, and environmental pollution—issues directly governed by Article 21’s guarantee of dignity and privacy.',
      actionDoNow:
        'Learn how to cite Article 21 alongside statutory remedies (RTI Act, Consumer Protection, DPDP safeguards) whenever a public office or service infringes basic dignity or due process.',
      actionCanDo:
        'Verify privacy permissions before sharing biometric or identity documents, keep written acknowledgments of official petitions, and share verified legal explanations with family members.',
      actionWillDo:
        'Stand together for transparent public services, insist on reasoned written orders instead of arbitrary refusals, and build constitutional literacy circles in local neighborhoods.',
      mediaUrl: '',
      mediaMimeType: '',
      audioUrl: '/api/spotlights/media/sample-audio-action.wav',
      durationSec: 95,
      versionNumber: 1,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `${spotlightId}-f6-video-closing`,
      spotlightId,
      frameOrder: 6,
      frameType: 'video',
      kicker: 'CMS Spotlight Video 02 · Closing Reflection',
      title: 'Dr. B. R. Ambedkar’s Vision: Constitutional Morality in Action',
      bodyText:
        'Closing video frame reminding readers that constitutional rights endure only when citizens practice constitutional morality every single day.',
      actionDoNow: '',
      actionCanDo: '',
      actionWillDo: '',
      currentContext: '',
      mediaUrl: '/media/sample-spotlight-action.mp4',
      mediaMimeType: 'video/mp4',
      audioUrl: '',
      durationSec: 2,
      versionNumber: 1,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  return {
    id: spotlightId,
    spotlightDate: dateIso,
    title: 'Article 21: Life, Liberty & Digital Dignity',
    subtitle:
      'Scrollable full-screen constitutional spotlight with CMS videos, deep meaning, verbatim text, and real-world civic action steps.',
    articleNumber: 'Article 21',
    bookId: 'constitution-india',
    chapterId: 'ind-preamble-rights',
    clauseId: 'ind-art-21',
    coverImageUrl: undefined,
    status: 'published',
    autoRenderDaily: true,
    notifyTimeMidnight: true,
    notifyTimeMorning: true,
    versionNumber: 1,
    isDeleted: false,
    createdByEmail: 'mnsimhasima@gmail.com',
    createdAt: nowIso,
    updatedAt: nowIso,
    frames,
  };
}
