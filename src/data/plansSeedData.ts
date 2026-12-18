import type {
  PlanCategoryColorToken,
  PlanCategoryRecord,
  PlanDayItemRecord,
  PlanDayItemType,
  PlanDayRecord,
  StudyPlanRecord,
} from '../types/backend';

export function createSeedPlanCategories(nowIso = new Date().toISOString()): PlanCategoryRecord[] {
  const base = (
    id: string,
    parentId: string | null,
    name: string,
    slug: string,
    description: string,
    colorToken: PlanCategoryColorToken,
    iconName: string,
    displayOrder: number,
    coverImageUrl?: string
  ): PlanCategoryRecord => ({
    id,
    parentId,
    name,
    slug,
    description,
    colorToken,
    iconName,
    coverImageUrl,
    displayOrder,
    isActive: true,
    versionNumber: 1,
    isDeleted: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  return [
    // Level 1 Parent Categories
    base(
      'cat-constitution',
      null,
      'Constitution',
      'constitution',
      'Full constitutional text, Preamble, Fundamental Rights, Directive Principles, and Amendments.',
      'cobalt',
      'landmark',
      1,
      '/media/plans/plan-constitution-365-cover.jpg'
    ),
    base(
      'cat-law',
      null,
      'Law',
      'law',
      'Statutory frameworks including BNS Criminal Law, Civil Procedure, Family, and Corporate Law.',
      'emerald',
      'scale',
      2,
      '/media/plans/plan-indian-law-cover.jpg'
    ),
    base(
      'cat-ambedkar-books',
      null,
      'Ambedkar Books',
      'ambedkar-books',
      'Collected works, speeches, constitutional debates, and foundational scholarship of Dr. B. R. Ambedkar.',
      'amber',
      'book-open',
      3,
      '/media/plans/plan-ambedkar-books-cover.jpg'
    ),
    base(
      'cat-case-laws',
      null,
      'Case Laws',
      'case-laws',
      'Landmark Supreme Court judgments, Basic Structure rulings, and constitutional remedies.',
      'sapphire',
      'gavel',
      4,
      '/media/plans/plan-case-laws-cover.jpg'
    ),

    // Level 2 Sub-Categories: Constitution
    base('sub-365-constitution', 'cat-constitution', '365-Day Constitution', '365-day-constitution', 'Year-long daily constitutional reading roadmap.', 'cobalt', 'calendar', 1),
    base('sub-fundamental-rights', 'cat-constitution', 'Fundamental Rights', 'fundamental-rights', 'Part III guarantees of equality, freedom, life, and remedies.', 'cobalt', 'shield', 2),
    base('sub-directive-principles', 'cat-constitution', 'Directive Principles', 'directive-principles', 'Part IV social and economic welfare mandates.', 'cobalt', 'compass', 3),
    base('sub-amendments', 'cat-constitution', 'Amendments', 'amendments', 'Key constitutional amendments shaping Indian democracy.', 'cobalt', 'layers', 4),
    base('sub-preamble', 'cat-constitution', 'Preamble', 'preamble', 'Sovereign, Socialist, Secular, Democratic Republic values.', 'cobalt', 'scroll', 5),

    // Level 2 Sub-Categories: Law
    base('sub-criminal-law-bns', 'cat-law', 'Criminal Law / BNS', 'criminal-law-bns', 'Bharatiya Nyaya Sanhita, fair arrest safeguards, and due process.', 'emerald', 'shield-alert', 1),
    base('sub-civil-law', 'cat-law', 'Civil Law', 'civil-law', 'Torts, writ remedies, consumer protection, and civic duties.', 'emerald', 'file-text', 2),
    base('sub-constitutional-law', 'cat-law', 'Constitutional Law', 'constitutional-law', 'Judicial review, federalism, and separation of powers.', 'emerald', 'landmark', 3),
    base('sub-family-law', 'cat-law', 'Family Law', 'family-law', 'Equality, guardianship, maintenance, and personal rights.', 'emerald', 'users', 4),
    base('sub-corporate-law', 'cat-law', 'Corporate Law', 'corporate-law', 'Digital governance, data protection, and regulatory compliance.', 'emerald', 'briefcase', 5),

    // Level 2 Sub-Categories: Ambedkar Books
    base('sub-annihilation-of-caste', 'cat-ambedkar-books', 'Annihilation of Caste', 'annihilation-of-caste', 'Dr. Ambedkar’s classic critique of social hierarchy and call for fraternity.', 'amber', 'book', 1),
    base('sub-writings-speeches', 'cat-ambedkar-books', 'Writings & Speeches', 'writings-and-speeches', 'Constituent Assembly addresses and parliamentary jurisprudence.', 'amber', 'mic', 2),
    base('sub-states-minorities', 'cat-ambedkar-books', 'States and Minorities', 'states-and-minorities', 'Constitutional safeguards and state socialism proposals.', 'amber', 'shield', 3),
    base('sub-buddha-dhamma', 'cat-ambedkar-books', 'Buddha and His Dhamma', 'buddha-and-his-dhamma', 'Ethical foundations of liberty, equality, and fraternity.', 'amber', 'sun', 4),

    // Level 2 Sub-Categories: Case Laws
    base('sub-landmark-judgments', 'cat-case-laws', 'Landmark Judgments', 'landmark-judgments', 'Foundational Supreme Court constitutional bench decisions.', 'sapphire', 'gavel', 1),
    base('sub-basic-structure-cases', 'cat-case-laws', 'Basic Structure Cases', 'basic-structure-cases', 'Kesavananda Bharati, Minerva Mills, and limits on amending power.', 'sapphire', 'columns', 2),
    base('sub-fundamental-rights-cases', 'cat-case-laws', 'Fundamental Rights Cases', 'fundamental-rights-cases', 'Maneka Gandhi, Puttaswamy, and Navtej Singh Johar rulings.', 'sapphire', 'scale', 3),
    base('sub-recent-sc-rulings', 'cat-case-laws', 'Recent Supreme Court Rulings', 'recent-supreme-court-rulings', 'Contemporary constitutional bench decisions and digital rights.', 'sapphire', 'sparkles', 4),
  ];
}

function makeItem(
  planId: string,
  planDayId: string,
  itemOrder: number,
  itemType: PlanDayItemType,
  partial: Partial<PlanDayItemRecord> & { id: string; title: string },
  nowIso: string
): PlanDayItemRecord {
  return {
    id: partial.id,
    planDayId,
    planId,
    itemOrder,
    itemType,
    title: partial.title,
    subtitle: partial.subtitle ?? '',
    bookId: partial.bookId ?? 'india-constitution',
    chapterId: partial.chapterId ?? 'in-part3',
    clauseId: partial.clauseId ?? 'in-art-21',
    articleRef: partial.articleRef ?? '',
    caseName: partial.caseName ?? '',
    legalSections: partial.legalSections ?? '',
    previousContext: partial.previousContext ?? '',
    legalIssues: partial.legalIssues ?? '',
    resolution: partial.resolution ?? '',
    readingText: partial.readingText ?? '',
    videoUrl: partial.videoUrl,
    audioUrl: partial.audioUrl,
    durationMinutes: partial.durationMinutes ?? 4,
    isDeleted: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function createSeedStudyPlans(nowIso = new Date().toISOString()): StudyPlanRecord[] {
  // ---------------------------------------------------------------------------
  // SAMPLE PLAN 1: 5-Day Video + Case Law Plan
  // ---------------------------------------------------------------------------
  const caseLawPlanId = 'plan-landmark-case-laws';
  const caseLawDays: PlanDayRecord[] = [
    {
      id: 'cl-day-1',
      planId: caseLawPlanId,
      dayNumber: 1,
      title: 'Kesavananda Bharati & Basic Structure Doctrine',
      subtitle: 'How a 13-judge Supreme Court bench safeguarded constitutional identity forever.',
      commentaryText:
        'In 1973, the Supreme Court delivered its largest ever constitutional bench judgment in Kesavananda Bharati v. State of Kerala. By a 7–6 majority, the Court held that while Parliament has wide power under Article 368 to amend the Constitution, it cannot alter or destroy the Constitution’s "Basic Structure"—including democracy, secularism, judicial review, federalism, and fundamental freedoms.\n\nWatch today’s explanation video to understand how this doctrine prevents temporary political majorities from erasing core citizen rights.',
      explanationVideoUrl: '/media/plans/sample-plan-kesavananda.mp4',
      videoDurationSec: 8,
      audioUrl: '/api/spotlights/media/sample-audio-overview.wav',
      authorNote:
        'Focus on how Article 368 balances democratic change with enduring constitutional limits.',
      estimatedMinutes: 9,
      versionNumber: 1,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      items: [
        makeItem(
          caseLawPlanId,
          'cl-day-1',
          1,
          'video_commentary',
          {
            id: 'cl-d1-item-1',
            title: 'Explanation Video & Commentary: Basic Structure',
            subtitle: 'CMS Video Brief · Adv. Meera Deshmukh',
            bookId: 'india-constitution',
            chapterId: 'in-part3',
            clauseId: 'in-art-32',
            videoUrl: '/media/plans/sample-plan-kesavananda.mp4',
            readingText:
              'Parliament may amend provisions under Article 368, yet the essential constitutional identity—supremacy of the Constitution, rule of law, separation of powers, and fundamental rights—remains inviolable.',
            durationMinutes: 4,
          },
          nowIso
        ),
        makeItem(
          caseLawPlanId,
          'cl-day-1',
          2,
          'case_law',
          {
            id: 'cl-d1-item-2',
            title: 'Case Law: Kesavananda Bharati v. State of Kerala (1973)',
            subtitle: 'AIR 1973 SC 1461 · 13-Judge Constitutional Bench',
            bookId: 'india-constitution',
            chapterId: 'in-part3',
            clauseId: 'in-art-32',
            articleRef: 'Article 368 & Article 13 & Article 32',
            caseName: 'His Holiness Kesavananda Bharati Sripadagalvaru v. State of Kerala',
            legalSections: 'Constitution of India: Articles 13, 31B, 32, 368; 24th & 25th Amendments',
            previousContext:
              'Following Golaknath (1967), Parliament passed the 24th Amendment asserting unlimited power to amend any part of the Constitution, including Part III Fundamental Rights.',
            legalIssues:
              'Does Article 368 empower Parliament to abrogate Fundamental Rights or alter the essential identity of the Constitution?',
            resolution:
              'Held (7–6): Parliament can amend any provision, including Part III, provided the amendment does not damage or destroy the Basic Structure of the Constitution.',
            readingText:
              'Justice H. R. Khanna’s decisive opinion anchored constitutional supremacy: "Amendment" cannot mean destruction or abrogation of the foundational charter.',
            durationMinutes: 5,
          },
          nowIso
        ),
        makeItem(
          caseLawPlanId,
          'cl-day-1',
          3,
          'constitution_article',
          {
            id: 'cl-d1-item-3',
            title: 'Constitution Article 32: Constitutional Remedies',
            subtitle: 'The enforceability guarantee protecting every Basic Structure right',
            bookId: 'india-constitution',
            chapterId: 'in-part3',
            clauseId: 'in-art-32',
            articleRef: 'Article 32',
            readingText:
              'The right to move the Supreme Court by appropriate proceedings for the enforcement of the rights conferred by Part III is guaranteed through writs of habeas corpus, mandamus, prohibition, quo warranto, and certiorari.',
            durationMinutes: 3,
          },
          nowIso
        ),
      ],
    },
    {
      id: 'cl-day-2',
      planId: caseLawPlanId,
      dayNumber: 2,
      title: 'Maneka Gandhi & Golden Triangle of Rights',
      subtitle: 'Transforming "procedure established by law" into fair, just, and reasonable due process.',
      commentaryText:
        'Before 1978, courts read Article 21 narrowly: any duly enacted statute could curb personal liberty. In Maneka Gandhi v. Union of India, a seven-judge bench united Articles 14, 19, and 21 into the "Golden Triangle", declaring that every law restricting liberty must be non-arbitrary, fair, just, and reasonable.',
      explanationVideoUrl: '/media/plans/sample-plan-rights.mp4',
      videoDurationSec: 8,
      audioUrl: '/api/spotlights/media/sample-audio-definition.wav',
      authorNote: 'Notice how Articles 14, 19, and 21 reinforce one another rather than acting as isolated silos.',
      estimatedMinutes: 8,
      versionNumber: 1,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      items: [
        makeItem(
          caseLawPlanId,
          'cl-day-2',
          1,
          'video_commentary',
          {
            id: 'cl-d2-item-1',
            title: 'Explanation Video: The Golden Triangle (Arts. 14, 19, 21)',
            subtitle: 'Visual breakdown of procedural fairness',
            bookId: 'india-constitution',
            chapterId: 'in-part3',
            clauseId: 'in-art-21',
            videoUrl: '/media/plans/sample-plan-rights.mp4',
            readingText:
              'Every state action impinging on life or liberty must simultaneously pass equality (Art. 14), reasonableness (Art. 19), and substantive due process (Art. 21).',
            durationMinutes: 3,
          },
          nowIso
        ),
        makeItem(
          caseLawPlanId,
          'cl-day-2',
          2,
          'case_law',
          {
            id: 'cl-d2-item-2',
            title: 'Case Law: Maneka Gandhi v. Union of India (1978)',
            subtitle: 'AIR 1978 SC 597 · 7-Judge Constitutional Bench',
            bookId: 'india-constitution',
            chapterId: 'in-part3',
            clauseId: 'in-art-21',
            articleRef: 'Articles 14, 19(1)(a), 21',
            caseName: 'Maneka Gandhi v. Union of India',
            legalSections: 'Passports Act 1967 Section 10(3)(c); Constitution Articles 14, 19, 21',
            previousContext:
              'The petitioner’s passport was impounded in "public interest" without prior notice or reasons, relying on A. K. Gopalan (1950) that Article 21 only required an enacted statute.',
            legalIssues:
              'Is "procedure established by law" under Article 21 valid if it is arbitrary or denies natural justice (audi alteram partem)?',
            resolution:
              'Held: Procedure under Article 21 must be right, just, and fair—not arbitrary, fanciful, or oppressive. Audi alteram partem (right to be heard) is integral to constitutional fairness.',
            readingText:
              'Overruling Gopalan’s silo theory, Justice P. N. Bhagwati wrote that Fundamental Rights weave an integrated constitutional pattern.',
            durationMinutes: 5,
          },
          nowIso
        ),
        makeItem(
          caseLawPlanId,
          'cl-day-2',
          3,
          'constitution_article',
          {
            id: 'cl-d2-item-3',
            title: 'Constitution Article 21: Life & Personal Liberty',
            subtitle: 'Read the primary text and dignity examples',
            bookId: 'india-constitution',
            chapterId: 'in-part3',
            clauseId: 'in-art-21',
            articleRef: 'Article 21',
            readingText:
              'No person shall be deprived of his life or personal liberty except according to procedure established by law.',
            durationMinutes: 3,
          },
          nowIso
        ),
      ],
    },
    {
      id: 'cl-day-3',
      planId: caseLawPlanId,
      dayNumber: 3,
      title: 'Justice K. S. Puttaswamy & Right to Privacy',
      subtitle: 'Nine judges unanimously affirm privacy as intrinsic to Article 21 dignity.',
      commentaryText:
        'In 2017, a nine-judge bench unanimously recognized privacy as a Fundamental Right protected under Article 21. The Court traced bodily autonomy, informational privacy, and personal choice directly to human dignity.',
      explanationVideoUrl: '/media/plans/sample-plan-kesavananda.mp4',
      videoDurationSec: 8,
      audioUrl: '/api/spotlights/media/sample-audio-article.wav',
      authorNote: 'Connect Puttaswamy’s three-part proportionality test to modern digital consent laws.',
      estimatedMinutes: 8,
      versionNumber: 1,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      items: [
        makeItem(
          caseLawPlanId,
          'cl-day-3',
          1,
          'video_commentary',
          {
            id: 'cl-d3-item-1',
            title: 'Video Commentary: Digital Dignity & Proportionality',
            subtitle: 'Legality, legitimate aim, and proportionality explained',
            bookId: 'digital-rights-rti',
            chapterId: 'dig-ch1-privacy-rti',
            clauseId: 'dig-1-1',
            videoUrl: '/media/plans/sample-plan-kesavananda.mp4',
            readingText:
              'Any restriction on privacy requires a valid law, a legitimate state aim, and strict proportionality between means and ends.',
            durationMinutes: 3,
          },
          nowIso
        ),
        makeItem(
          caseLawPlanId,
          'cl-day-3',
          2,
          'case_law',
          {
            id: 'cl-d3-item-2',
            title: 'Case Law: Justice K. S. Puttaswamy (Retd.) v. Union of India (2017)',
            subtitle: '(2017) 10 SCC 1 · 9-Judge Unanimous Bench',
            bookId: 'digital-rights-rti',
            chapterId: 'dig-ch1-privacy-rti',
            clauseId: 'dig-1-1',
            articleRef: 'Article 21 · Digital Consent',
            caseName: 'Justice K. S. Puttaswamy (Retd.) v. Union of India',
            legalSections: 'Constitution Articles 14, 19, 21; Aadhaar Act 2016',
            previousContext:
              'Earlier decisions in M. P. Sharma (1954) and Kharak Singh (1962) created ambiguity on whether privacy was an explicit fundamental right.',
            legalIssues:
              'Is the right to privacy an intrinsic Fundamental Right under Part III of the Constitution?',
            resolution:
              'Unanimously Held (9–0): Privacy is constitutionally protected as an intrinsic part of life and personal liberty under Article 21, overruling M. P. Sharma and Kharak Singh.',
            readingText:
              'Informational self-determination empowers citizens to control personal data and hold digital platforms and state agencies accountable.',
            durationMinutes: 5,
          },
          nowIso
        ),
      ],
    },
    {
      id: 'cl-day-4',
      planId: caseLawPlanId,
      dayNumber: 4,
      title: 'Minerva Mills & Harmony of Rights and Duties',
      subtitle: 'Balancing Part III Fundamental Rights with Part IV Directive Principles.',
      commentaryText:
        'In Minerva Mills (1980), the Supreme Court struck down clauses of the 42nd Amendment that claimed unlimited amending power and subordinated all Fundamental Rights. The Court described Parts III and IV as two wheels of a single constitutional chariot.',
      explanationVideoUrl: '/media/plans/sample-plan-rights.mp4',
      videoDurationSec: 8,
      audioUrl: '/api/spotlights/media/sample-audio-action.wav',
      authorNote: 'Notice why judicial review cannot be excluded from constitutional amendments.',
      estimatedMinutes: 7,
      versionNumber: 1,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      items: [
        makeItem(
          caseLawPlanId,
          'cl-day-4',
          1,
          'case_law',
          {
            id: 'cl-d4-item-1',
            title: 'Case Law: Minerva Mills Ltd. v. Union of India (1980)',
            subtitle: 'AIR 1980 SC 1789 · 5-Judge Constitutional Bench',
            bookId: 'india-constitution',
            chapterId: 'in-part3',
            clauseId: 'in-art-14',
            articleRef: 'Articles 14, 19, 31C, 368',
            caseName: 'Minerva Mills Ltd. v. Union of India',
            legalSections: '42nd Amendment Act 1976 Sections 4 & 55; Constitution Article 368(4)-(5)',
            previousContext:
              'During the Emergency, the 42nd Amendment barred courts from reviewing constitutional amendments and gave blanket immunity over Articles 14 and 19.',
            legalIssues:
              'Can Parliament use its limited amending power to grant itself unlimited amending power and remove judicial review?',
            resolution:
              'Held: A limited amending power is itself a Basic Feature of the Constitution. Judicial review and the harmony between Fundamental Rights and Directive Principles cannot be destroyed.',
            readingText:
              'Chief Justice Y. V. Chandrachud affirmed that the Indian Constitution rests on the bedrock of balance between Part III liberties and Part IV social welfare goals.',
            durationMinutes: 4,
          },
          nowIso
        ),
        makeItem(
          caseLawPlanId,
          'cl-day-4',
          2,
          'constitution_article',
          {
            id: 'cl-d4-item-2',
            title: 'Constitution Article 14: Equality Before Law',
            subtitle: 'Prohibition of arbitrary state classification',
            bookId: 'india-constitution',
            chapterId: 'in-part3',
            clauseId: 'in-art-14',
            articleRef: 'Article 14',
            readingText:
              'The State shall not deny to any person equality before the law or the equal protection of the laws within the territory of India.',
            durationMinutes: 3,
          },
          nowIso
        ),
      ],
    },
    {
      id: 'cl-day-5',
      planId: caseLawPlanId,
      dayNumber: 5,
      title: 'Navtej Singh Johar & Constitutional Morality',
      subtitle: 'Applying Dr. Ambedkar’s constitutional morality to affirm equal human dignity.',
      commentaryText:
        'In 2018, the Supreme Court decriminalized consensual adult relationships by striking down the unconstitutional portion of Section 377 IPC, expressly citing Dr. B. R. Ambedkar’s warning that constitutional morality must prevail over shifting social prejudice.',
      explanationVideoUrl: '/media/plans/sample-plan-kesavananda.mp4',
      videoDurationSec: 8,
      audioUrl: '/api/spotlights/media/sample-audio-overview.wav',
      authorNote: 'Reflect on Dr. Ambedkar’s 1948 Constituent Assembly speech alongside the 2018 judgment.',
      estimatedMinutes: 8,
      versionNumber: 1,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      items: [
        makeItem(
          caseLawPlanId,
          'cl-day-5',
          1,
          'case_law',
          {
            id: 'cl-d5-item-1',
            title: 'Case Law: Navtej Singh Johar v. Union of India (2018)',
            subtitle: '(2018) 10 SCC 1 · 5-Judge Constitutional Bench',
            bookId: 'ambedkar-constitutional-history',
            chapterId: 'amb-ch2-mahad-constitution',
            clauseId: 'amb-2-2',
            articleRef: 'Articles 14, 15, 19, 21',
            caseName: 'Navtej Singh Johar v. Union of India',
            legalSections: 'Indian Penal Code Section 377; Constitution Articles 14, 15, 19(1)(a), 21',
            previousContext:
              'Following Suresh Kumar Koushal (2013), challenges argued that criminalizing consensual adult dignity violated equality, privacy, and non-discrimination.',
            legalIssues:
              'Does constitutional morality require protecting individual dignity and equality regardless of majoritarian social stigma?',
            resolution:
              'Unanimously Held (5–0): Section 377 is unconstitutional insofar as it criminalizes consensual adult conduct. Constitutional morality overrides popular prejudice.',
            readingText:
              'The Court expressly invoked Dr. B. R. Ambedkar’s speech of November 4, 1948, affirming fraternity, liberty, and equality as a single democratic union.',
            durationMinutes: 4,
          },
          nowIso
        ),
        makeItem(
          caseLawPlanId,
          'cl-day-5',
          2,
          'ambedkar_book',
          {
            id: 'cl-d5-item-2',
            title: 'Dr. Ambedkar: Liberty, Equality & Fraternity Union',
            subtitle: 'Constitutional Morality excerpt from Ambedkar History',
            bookId: 'ambedkar-constitutional-history',
            chapterId: 'amb-ch2-mahad-constitution',
            clauseId: 'amb-2-2',
            articleRef: 'Section 2.2 · Social Democracy',
            readingText:
              'Liberty cannot be divorced from equality; equality cannot be divorced from liberty. Nor can liberty and equality be divorced from fraternity.',
            durationMinutes: 4,
          },
          nowIso
        ),
      ],
    },
  ];

  const caseLawPlan: StudyPlanRecord = {
    id: caseLawPlanId,
    slug: 'landmark-case-laws-fundamental-rights',
    title: 'Landmark Case Laws & Fundamental Rights',
    subtitle: '5-Day Video & Judgment Deep-Dive on Supreme Court Doctrines',
    description:
      'Master five landmark Indian Supreme Court rulings—from Kesavananda Bharati’s Basic Structure Doctrine to Maneka Gandhi, Puttaswamy Privacy, Minerva Mills, and Navtej Singh Johar—with CMS explanation videos and verbatim constitutional links.',
    categoryIds: ['cat-case-laws', 'cat-constitution'],
    subCategoryIds: [
      'sub-landmark-judgments',
      'sub-basic-structure-cases',
      'sub-fundamental-rights-cases',
      'sub-fundamental-rights',
    ],
    durationDays: 5,
    coverImageUrl: '/media/plans/plan-case-laws-cover.jpg',
    introVideoUrl: '/media/plans/sample-plan-kesavananda.mp4',
    hasVideo: true,
    hasAudio: true,
    authorName: 'Adv. Meera Deshmukh',
    authorRole: 'Senior Constitutional Law Educator',
    authorBio:
      'Appellate advocate and constitutional curriculum lead teaching Supreme Court jurisprudence in plain language across English, Telugu, and Hindi.',
    featuredRank: 1,
    completionCount: 14820,
    status: 'published',
    reviewNotes: 'Approved with 5 full video commentaries and linked case breakdowns.',
    reviewedByEmail: 'arjun.reviewer@constitutionlaw.org',
    createdByUid: 'seed-admin',
    createdByEmail: 'mnsimhasima@gmail.com',
    versionNumber: 1,
    isDeleted: false,
    createdAt: nowIso,
    updatedAt: nowIso,
    days: caseLawDays,
  };

  // ---------------------------------------------------------------------------
  // SAMPLE PLAN 2: 365-Day Image + Constitution Plan (Seeded Days 1-7)
  // ---------------------------------------------------------------------------
  const const365Id = 'plan-constitution-365';
  const const365DaySpecs: Array<{
    day: number;
    title: string;
    subtitle: string;
    commentary: string;
    articleRef: string;
    clauseId: string;
    readingText: string;
    videoUrl?: string;
  }> = [
    {
      day: 1,
      title: 'The Preamble: Sovereign, Socialist, Secular, Democratic Republic',
      subtitle: 'Understanding the moral compass and opening promise of the Constitution.',
      commentary:
        'Begin your 365-day journey through the Constitution of India with the Preamble. Drafted after intense Constituent Assembly debate, the Preamble declares that sovereignty flows from "We, the People of India" and commits the republic to Justice, Liberty, Equality, and Fraternity.',
      articleRef: 'The Preamble',
      clauseId: 'in-art-14',
      readingText:
        'WE, THE PEOPLE OF INDIA, having solemnly resolved to constitute India into a SOVEREIGN SOCIALIST SECULAR DEMOCRATIC REPUBLIC and to secure to all its citizens Justice, Liberty, Equality, and Fraternity assuring the dignity of the individual and the unity and integrity of the Nation.',
      videoUrl: '/media/plans/sample-plan-rights.mp4',
    },
    {
      day: 2,
      title: 'Part I & II: Union Territory & Constitutional Citizenship',
      subtitle: 'Articles 1–11 establishing a "Union of States" and inclusive civic belonging.',
      commentary:
        'Dr. B. R. Ambedkar explained why Article 1 calls India a "Union of States" rather than a loose federation: states have no right to secede, preserving national unity while guaranteeing democratic federalism across states and territories.',
      articleRef: 'Articles 1–11',
      clauseId: 'in-art-14',
      readingText:
        'India, that is Bharat, shall be a Union of States. Constitutional citizenship at commencement rested on birth, domicile, and non-discriminatory civic equality.',
    },
    {
      day: 3,
      title: 'Articles 12–13: Defining "The State" & Judicial Review',
      subtitle: 'Why any law violating Fundamental Rights is constitutionally void.',
      commentary:
        'Article 13 places a clear constitutional boundary around legislative and executive power: laws inconsistent with Part III Fundamental Rights are void to the extent of inconsistency, empowering High Courts and the Supreme Court to protect citizens.',
      articleRef: 'Articles 12 & 13',
      clauseId: 'in-art-32',
      readingText:
        'The State shall not make any law which takes away or abridges the rights conferred by Part III, and any law made in contravention shall, to the extent of the contravention, be void.',
    },
    {
      day: 4,
      title: 'Article 14: Equality Before the Law',
      subtitle: 'No person stands above the law; arbitrariness is the sworn enemy of equality.',
      commentary:
        'Article 14 applies to every person—citizens and non-citizens alike. It combines the British rule of "equality before the law" (no special privilege) with the American guarantee of "equal protection of the laws" (reasonable classification without arbitrariness).',
      articleRef: 'Article 14',
      clauseId: 'in-art-14',
      readingText:
        'The State shall not deny to any person equality before the law or the equal protection of the laws within the territory of India.',
    },
    {
      day: 5,
      title: 'Articles 15–18: Non-Discrimination & Dignity',
      subtitle: 'Prohibiting caste/gender/religious bias and abolishing untouchability.',
      commentary:
        'Articles 15 through 18 confront historical inequality head-on: guaranteeing equal access to public spaces, equal opportunity in public employment, abolition of untouchability under Article 17, and abolition of hereditary titles under Article 18.',
      articleRef: 'Articles 15–18',
      clauseId: 'in-art-14',
      readingText:
        'The State shall not discriminate against any citizen on grounds only of religion, race, caste, sex, place of birth or any of them. "Untouchability" is abolished and its practice in any form is forbidden.',
    },
    {
      day: 6,
      title: 'Articles 19–20: Six Democratic Freedoms & Justice Protections',
      subtitle: 'Speech, peaceful assembly, association, movement, and protection against retroactive punishment.',
      commentary:
        'Article 19 protects six core civic freedoms subject only to narrow, reasonable restrictions, while Article 20 protects every person against ex-post-facto criminal laws, double jeopardy, and compelled self-incrimination.',
      articleRef: 'Articles 19 & 20',
      clauseId: 'in-art-21',
      readingText:
        'All citizens shall have the right to freedom of speech and expression, peaceful assembly without arms, forming associations, moving freely, residing anywhere in India, and practising any profession.',
    },
    {
      day: 7,
      title: 'Articles 21 & 32: Life, Dignity & Constitutional Remedies',
      subtitle: 'Completing Week 1 with the soul of the Constitution.',
      commentary:
        'Week 1 concludes with the twin pillars of Indian liberty: Article 21 (Right to Life, Dignity, Privacy, and Fair Procedure) and Article 32 (Right to Constitutional Remedies—which Dr. Ambedkar called the very heart and soul of the Constitution).',
      articleRef: 'Articles 21 & 32',
      clauseId: 'in-art-32',
      readingText:
        'No person shall be deprived of his life or personal liberty except according to procedure established by law. The right to move the Supreme Court for enforcement of Part III rights is guaranteed.',
    },
  ];

  const const365Days: PlanDayRecord[] = const365DaySpecs.map((spec) => {
    const dayId = `c365-day-${spec.day}`;
    return {
      id: dayId,
      planId: const365Id,
      dayNumber: spec.day,
      title: spec.title,
      subtitle: spec.subtitle,
      commentaryText: spec.commentary,
      explanationVideoUrl: spec.videoUrl,
      videoDurationSec: spec.videoUrl ? 8 : 0,
      audioUrl: '/api/spotlights/media/sample-audio-article.wav',
      authorNote: `Day ${spec.day} of 365 · Spend 5 minutes reading the commentary and primary article aloud.`,
      estimatedMinutes: 6,
      versionNumber: 1,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      items: [
        makeItem(
          const365Id,
          dayId,
          1,
          'video_commentary',
          {
            id: `${dayId}-item-1`,
            title: spec.videoUrl ? 'Day 1 Orientation Video & Commentary' : `Daily Commentary: ${spec.articleRef}`,
            subtitle: spec.subtitle,
            bookId: 'india-constitution',
            chapterId: 'in-part3',
            clauseId: spec.clauseId,
            videoUrl: spec.videoUrl,
            readingText: spec.commentary,
            durationMinutes: 3,
          },
          nowIso
        ),
        makeItem(
          const365Id,
          dayId,
          2,
          'constitution_article',
          {
            id: `${dayId}-item-2`,
            title: `Constitution Reading: ${spec.articleRef}`,
            subtitle: 'Primary Constitutional Text & Meaning',
            bookId: 'india-constitution',
            chapterId: 'in-part3',
            clauseId: spec.clauseId,
            articleRef: spec.articleRef,
            readingText: spec.readingText,
            durationMinutes: 3,
          },
          nowIso
        ),
      ],
    };
  });

  const const365Plan: StudyPlanRecord = {
    id: const365Id,
    slug: 'constitution-of-india-in-365-days',
    title: 'The Constitution of India in 365 Days',
    subtitle: 'Daily Bite-Sized Journey Across All Parts, Articles & Amendments',
    description:
      'Build a lifelong constitutional reading habit with 6-minute daily readings from the Preamble to Fundamental Rights, Directive Principles, Federalism, Judiciary, and Amendments. Seeded with Days 1–7 to begin Week 1 today.',
    categoryIds: ['cat-constitution'],
    subCategoryIds: ['sub-365-constitution', 'sub-preamble', 'sub-fundamental-rights'],
    durationDays: 365,
    coverImageUrl: '/media/plans/plan-constitution-365-cover.jpg',
    introVideoUrl: '/media/plans/sample-plan-rights.mp4',
    hasVideo: true,
    hasAudio: true,
    authorName: 'Justice (Retd.) K. Venkatraman',
    authorRole: 'Constitutional Scholar & Editorial Chair',
    authorBio:
      'Former High Court judge and civic educator dedicated to making every Article of India’s Constitution clear and accessible to citizens in 365 daily sessions.',
    featuredRank: 2,
    completionCount: 28450,
    status: 'published',
    reviewNotes: 'Week 1 (Days 1–7) verified for 365-day launch track.',
    reviewedByEmail: 'arjun.reviewer@constitutionlaw.org',
    createdByUid: 'seed-admin',
    createdByEmail: 'mnsimhasima@gmail.com',
    versionNumber: 1,
    isDeleted: false,
    createdAt: nowIso,
    updatedAt: nowIso,
    days: const365Days,
  };

  // ---------------------------------------------------------------------------
  // SAMPLE PLAN 3: Ambedkar Books Reading Track
  // ---------------------------------------------------------------------------
  const ambedkarPlanId = 'plan-ambedkar-essential-writings';
  const ambedkarPlan: StudyPlanRecord = {
    id: ambedkarPlanId,
    slug: 'ambedkar-constitutional-morality-writings',
    title: 'Dr. B.R. Ambedkar: Constitutional Morality & Social Justice',
    subtitle: '4-Day Essential Track Across Babasaheb’s Speeches & Human Rights Legacy',
    description:
      'Explore Dr. B. R. Ambedkar’s Columbia & LSE scholarship, the 1927 Mahad Satyagraha, his vision of social democracy, and why Article 32 is the soul of the Constitution.',
    categoryIds: ['cat-ambedkar-books', 'cat-constitution'],
    subCategoryIds: ['sub-writings-speeches', 'sub-annihilation-of-caste', 'sub-states-minorities'],
    durationDays: 4,
    coverImageUrl: '/media/plans/plan-ambedkar-books-cover.jpg',
    hasVideo: false,
    hasAudio: true,
    authorName: 'Dr. Ananya Rao',
    authorRole: 'Legal Historian & Ambedkar Fellow',
    authorBio:
      'Author and constitutional historian researching Constituent Assembly debates and Babasaheb Ambedkar’s writings on economic and social democracy.',
    featuredRank: 3,
    completionCount: 9640,
    status: 'published',
    reviewNotes: 'Published with verified chapter links to Ambedkar History.',
    reviewedByEmail: 'mnsimhasima@gmail.com',
    createdByUid: 'staff-editor-1',
    createdByEmail: 'kavya.editor@constitutionlaw.org',
    versionNumber: 1,
    isDeleted: false,
    createdAt: nowIso,
    updatedAt: nowIso,
    days: [
      {
        id: 'amb-p-day-1',
        planId: ambedkarPlanId,
        dayNumber: 1,
        title: 'Education as Emancipation',
        subtitle: 'Global scholarship shaping India’s modern constitutional architecture.',
        commentaryText:
          'Dr. Ambedkar’s academic rigor across Columbia University, the London School of Economics, and Gray’s Inn equipped him to draft a modern rights charter grounded in economics, law, and history.',
        videoDurationSec: 0,
        audioUrl: '/api/spotlights/media/sample-audio-overview.wav',
        authorNote: 'Observe how economic equity and civil liberties intersect in his early essays.',
        estimatedMinutes: 5,
        versionNumber: 1,
        isDeleted: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [
          makeItem(
            ambedkarPlanId,
            'amb-p-day-1',
            1,
            'ambedkar_book',
            {
              id: 'amb-p-d1-i1',
              title: 'Ambedkar History: Chapter 1 · Scholarship & Vision',
              subtitle: 'Educate, Agitate, Organize',
              bookId: 'ambedkar-constitutional-history',
              chapterId: 'amb-ch1-scholarship',
              clauseId: 'amb-1-1',
              articleRef: 'Section 1.1',
              readingText:
                'Cultivation of mind should be the ultimate aim of human existence; constitutional rights demand an informed and vigilant citizenry.',
              durationMinutes: 5,
            },
            nowIso
          ),
        ],
      },
      {
        id: 'amb-p-day-2',
        planId: ambedkarPlanId,
        dayNumber: 2,
        title: 'Mahad & Equal Civic Access',
        subtitle: 'Non-violent assertion of universal human dignity in 1927.',
        commentaryText:
          'At Mahad in 1927, Dr. Ambedkar framed civil access to public resources as a fundamental question of human equality—laying the groundwork for Article 15 and Article 17.',
        videoDurationSec: 0,
        authorNote: '',
        estimatedMinutes: 5,
        versionNumber: 1,
        isDeleted: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [
          makeItem(
            ambedkarPlanId,
            'amb-p-day-2',
            1,
            'ambedkar_book',
            {
              id: 'amb-p-d2-i1',
              title: 'Ambedkar History: Chapter 2 · Mahad Human Rights Charter',
              subtitle: 'Equal citizenship before law',
              bookId: 'ambedkar-constitutional-history',
              chapterId: 'amb-ch2-mahad-constitution',
              clauseId: 'amb-2-1',
              articleRef: 'Section 2.1',
              readingText:
                'We are not merely fighting for water; we are establishing the norm that all human beings are born equal in dignity and civic status.',
              durationMinutes: 5,
            },
            nowIso
          ),
        ],
      },
      {
        id: 'amb-p-day-3',
        planId: ambedkarPlanId,
        dayNumber: 3,
        title: 'Political vs. Social Democracy',
        subtitle: 'Why one-person-one-vote must be matched by social and economic equality.',
        commentaryText:
          'In his historic November 25, 1949 address to the Constituent Assembly, Dr. Ambedkar warned that political democracy cannot long endure unless social democracy stands at its base.',
        videoDurationSec: 0,
        authorNote: '',
        estimatedMinutes: 6,
        versionNumber: 1,
        isDeleted: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [
          makeItem(
            ambedkarPlanId,
            'amb-p-day-3',
            1,
            'ambedkar_book',
            {
              id: 'amb-p-d3-i1',
              title: 'Constituent Assembly Address: Liberty, Equality & Fraternity',
              subtitle: 'Grammar of Anarchy vs Constitutional Methods',
              bookId: 'ambedkar-constitutional-history',
              chapterId: 'amb-ch2-mahad-constitution',
              clauseId: 'amb-2-2',
              articleRef: 'Section 2.2',
              readingText:
                'Without fraternity, liberty and equality could not become a natural course of things; it would require a constable to enforce them.',
              durationMinutes: 6,
            },
            nowIso
          ),
        ],
      },
      {
        id: 'amb-p-day-4',
        planId: ambedkarPlanId,
        dayNumber: 4,
        title: 'Article 32: Soul of the Constitution',
        subtitle: 'Enforceable judicial remedies turning promises into reality.',
        commentaryText:
          'Asked which single article was most vital to the Constitution, Dr. Ambedkar named Article 32—calling it the very heart and soul without which the Constitution would be a nullity.',
        videoDurationSec: 0,
        authorNote: '',
        estimatedMinutes: 5,
        versionNumber: 1,
        isDeleted: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [
          makeItem(
            ambedkarPlanId,
            'amb-p-day-4',
            1,
            'constitution_article',
            {
              id: 'amb-p-d4-i1',
              title: 'Article 32: Right to Constitutional Remedies',
              subtitle: 'Supreme Court Writs',
              bookId: 'india-constitution',
              chapterId: 'in-part3',
              clauseId: 'in-art-32',
              articleRef: 'Article 32',
              readingText:
                'The Supreme Court shall have power to issue directions or orders or writs for the enforcement of any of the rights conferred by Part III.',
              durationMinutes: 5,
            },
            nowIso
          ),
        ],
      },
    ],
  };

  // ---------------------------------------------------------------------------
  // SAMPLE PLAN 4: Criminal & Civil Law Essentials (Law Category)
  // ---------------------------------------------------------------------------
  const citizenLawPlanId = 'plan-criminal-civil-essentials';
  const citizenLawPlan: StudyPlanRecord = {
    id: citizenLawPlanId,
    slug: 'criminal-and-civil-law-essentials',
    title: 'Criminal & Civil Law Essentials (BNS, Writs & RTI)',
    subtitle: '3-Day Practical Citizens Guide to Due Process, Arrest Safeguards & Writs',
    description:
      'Learn essential everyday statutory protections: arrest rights and presumption of innocence, High Court writ remedies & consumer protection, and Right to Information transparency.',
    categoryIds: ['cat-law'],
    subCategoryIds: ['sub-criminal-law-bns', 'sub-civil-law', 'sub-constitutional-law'],
    durationDays: 3,
    coverImageUrl: '/media/plans/plan-indian-law-cover.jpg',
    introVideoUrl: '/media/plans/sample-plan-rights.mp4',
    hasVideo: true,
    hasAudio: true,
    authorName: 'Karthik Reddy, LL.M.',
    authorRole: 'Practicing Advocate & Legal Literacy Mentor',
    authorBio:
      'Litigation counsel specializing in criminal procedure safeguards, writ petitions, and citizen consumer/RTI advocacy.',
    featuredRank: 4,
    completionCount: 7310,
    status: 'published',
    reviewNotes: 'Approved and cross-linked to statutory handbooks.',
    reviewedByEmail: 'arjun.reviewer@constitutionlaw.org',
    createdByUid: 'staff-editor-1',
    createdByEmail: 'kavya.editor@constitutionlaw.org',
    versionNumber: 1,
    isDeleted: false,
    createdAt: nowIso,
    updatedAt: nowIso,
    days: [
      {
        id: 'law-p-day-1',
        planId: citizenLawPlanId,
        dayNumber: 1,
        title: 'Fair Trial, Presumption of Innocence & Arrest Safeguards',
        subtitle: 'Procedural rights from detention through trial.',
        commentaryText:
          'Modern criminal justice under constitutional and BNS/BNSS standards guarantees every accused person notice of grounds of arrest, legal counsel, production before a magistrate within 24 hours, and the presumption of innocence.',
        explanationVideoUrl: '/media/plans/sample-plan-rights.mp4',
        videoDurationSec: 8,
        authorNote: '',
        estimatedMinutes: 6,
        versionNumber: 1,
        isDeleted: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [
          makeItem(
            citizenLawPlanId,
            'law-p-day-1',
            1,
            'video_commentary',
            {
              id: 'law-d1-i1',
              title: 'Video Brief: Constitutional Safeguards During Arrest',
              subtitle: 'Article 22 & Statutory Due Process',
              bookId: 'criminal-procedure-code',
              chapterId: 'crim-safeguards',
              clauseId: 'crim-1',
              videoUrl: '/media/plans/sample-plan-rights.mp4',
              readingText:
                'Every person arrested must be informed promptly of grounds of arrest and produced before a judicial magistrate within 24 hours.',
              durationMinutes: 3,
            },
            nowIso
          ),
          makeItem(
            citizenLawPlanId,
            'law-p-day-1',
            2,
            'law_section',
            {
              id: 'law-d1-i2',
              title: 'Criminal Procedure Safeguards · Presumption of Innocence',
              subtitle: 'Burden of proof beyond reasonable doubt',
              bookId: 'criminal-procedure-code',
              chapterId: 'crim-safeguards',
              clauseId: 'crim-1',
              legalSections: 'Article 22 · Criminal Procedure & BNS/BNSS Safeguards',
              readingText:
                'Until guilt is proven beyond reasonable doubt in an open, fair trial with legal representation, an accused person retains dignity and procedural protection.',
              durationMinutes: 3,
            },
            nowIso
          ),
        ],
      },
      {
        id: 'law-p-day-2',
        planId: citizenLawPlanId,
        dayNumber: 2,
        title: 'Civil Writs & Consumer Remedies',
        subtitle: 'Enforcing public accountability and fair commercial conduct.',
        commentaryText:
          'Civil law empowers individuals to seek injunctions, compensation, and High Court writ relief under Article 226 when administrative or commercial actors breach legal duties.',
        videoDurationSec: 0,
        authorNote: '',
        estimatedMinutes: 5,
        versionNumber: 1,
        isDeleted: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [
          makeItem(
            citizenLawPlanId,
            'law-p-day-2',
            1,
            'law_section',
            {
              id: 'law-d2-i1',
              title: 'Indian Law Handbook: Torts & High Court Writs',
              subtitle: 'Article 226 & Civil Redressal',
              bookId: 'indian-law-handbook',
              chapterId: 'ilaw-ch1-torts-writs',
              clauseId: 'ilaw-1-1',
              legalSections: 'Constitution Art. 226 · Law of Torts',
              readingText:
                'High Courts hold broad writ jurisdiction not only for Fundamental Rights but for "any other purpose" where public authorities act illegally.',
              durationMinutes: 5,
            },
            nowIso
          ),
        ],
      },
      {
        id: 'law-p-day-3',
        planId: citizenLawPlanId,
        dayNumber: 3,
        title: 'Digital Consent & Right to Information',
        subtitle: 'Using statutory transparency to verify public records and protect personal data.',
        commentaryText:
          'Combine RTI transparency requests with personal data consent rights to protect your privacy and inspect public decisions.',
        videoDurationSec: 0,
        authorNote: '',
        estimatedMinutes: 5,
        versionNumber: 1,
        isDeleted: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [
          makeItem(
            citizenLawPlanId,
            'law-p-day-3',
            1,
            'law_section',
            {
              id: 'law-d3-i1',
              title: 'Digital Rights & RTI: Citizen Transparency',
              subtitle: '30-day statutory reply & consent protections',
              bookId: 'digital-rights-rti',
              chapterId: 'dig-ch1-privacy-rti',
              clauseId: 'dig-1-2',
              legalSections: 'RTI Act 2005 · DPDP Principles',
              readingText:
                'Citizens can request public records from government offices with a statutory 30-day response duty (48 hours when life or liberty is at stake).',
              durationMinutes: 5,
            },
            nowIso
          ),
        ],
      },
    ],
  };

  // ---------------------------------------------------------------------------
  // SAMPLE PLAN 5: Pending Review Draft for CMS Review Queue Demonstration
  // ---------------------------------------------------------------------------
  const reviewDraftId = 'plan-dpdp-privacy-review';
  const reviewDraftPlan: StudyPlanRecord = {
    id: reviewDraftId,
    slug: 'digital-data-protection-dpdp-guide',
    title: 'Digital Personal Data Protection Act (DPDP) Compliance Track',
    subtitle: '2-Day Editorial Submission Ready for Reviewer Verification',
    description:
      'Submitted by Legal Editor for Reviewer inspection: practical guide to Notice & Consent, Data Principal rights, and Supreme Court privacy jurisprudence.',
    categoryIds: ['cat-law', 'cat-case-laws'],
    subCategoryIds: ['sub-corporate-law', 'sub-recent-sc-rulings'],
    durationDays: 2,
    coverImageUrl: '/media/plans/plan-indian-law-cover.jpg',
    introVideoUrl: '/media/plans/sample-plan-kesavananda.mp4',
    hasVideo: true,
    hasAudio: false,
    authorName: 'Kavya N.',
    authorRole: 'Legal Editor · Digital Governance',
    authorBio: 'Editorial contributor specializing in privacy law, statutory compliance, and citizen digital rights.',
    featuredRank: 10,
    completionCount: 0,
    status: 'in_review',
    reviewNotes: 'Submitted for Reviewer check of Case Law citation and explanation video playback.',
    reviewedByEmail: '',
    createdByUid: 'staff-editor-1',
    createdByEmail: 'kavya.editor@constitutionlaw.org',
    versionNumber: 1,
    isDeleted: false,
    createdAt: nowIso,
    updatedAt: nowIso,
    days: [
      {
        id: 'dpdp-day-1',
        planId: reviewDraftId,
        dayNumber: 1,
        title: 'Informed Consent & Data Principal Rights',
        subtitle: 'Clear notice, purpose limitation, and right to withdraw consent.',
        commentaryText:
          'Under India’s Digital Personal Data Protection framework, every consent request must be free, specific, informed, unconditional, and unambiguous with an itemized notice.',
        explanationVideoUrl: '/media/plans/sample-plan-kesavananda.mp4',
        videoDurationSec: 8,
        authorNote: 'Check video caption sync before publishing.',
        estimatedMinutes: 5,
        versionNumber: 1,
        isDeleted: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [
          makeItem(
            reviewDraftId,
            'dpdp-day-1',
            1,
            'law_section',
            {
              id: 'dpdp-d1-i1',
              title: 'DPDP Act: Notice, Consent & Grievance Redressal',
              subtitle: 'Sections 5, 6 & 12',
              bookId: 'digital-rights-rti',
              chapterId: 'dig-ch1-privacy-rti',
              clauseId: 'dig-1-1',
              legalSections: 'DPDP Act Sections 5, 6, 11–13',
              readingText:
                'Individuals (Data Principals) hold the right to obtain summaries of processed personal data, demand correction or erasure, and withdraw consent as easily as it was given.',
              durationMinutes: 5,
            },
            nowIso
          ),
        ],
      },
      {
        id: 'dpdp-day-2',
        planId: reviewDraftId,
        dayNumber: 2,
        title: 'Constitutional Proportionality in Digital Governance',
        subtitle: 'Linking statutory data rules back to Puttaswamy.',
        commentaryText:
          'Statutory data protection must always satisfy the constitutional standard laid down in Puttaswamy (2017): legality, necessity, and proportionality.',
        videoDurationSec: 0,
        authorNote: '',
        estimatedMinutes: 4,
        versionNumber: 1,
        isDeleted: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [
          makeItem(
            reviewDraftId,
            'dpdp-day-2',
            1,
            'case_law',
            {
              id: 'dpdp-d2-i1',
              title: 'Case Reference: Puttaswamy Proportionality Standard',
              subtitle: 'Constitutional boundary for exemptions',
              bookId: 'digital-rights-rti',
              chapterId: 'dig-ch1-privacy-rti',
              clauseId: 'dig-1-1',
              caseName: 'Justice K. S. Puttaswamy (Retd.) v. Union of India',
              legalSections: 'Article 21 · Proportionality Test',
              previousContext: 'Pre-statutory privacy claims relied solely on constitutional writs.',
              legalIssues: 'What constitutional limits govern state or corporate data processing?',
              resolution: 'Processing must pursue a legitimate aim and use the least intrusive means.',
              readingText: 'Proportionality protects democratic liberty in an algorithmic age.',
              durationMinutes: 4,
            },
            nowIso
          ),
        ],
      },
    ],
  };

  return [caseLawPlan, const365Plan, ambedkarPlan, citizenLawPlan, reviewDraftPlan];
}
