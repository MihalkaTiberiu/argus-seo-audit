export type Platform = 'wordpress' | 'other';
export type SeoPlugin = 'yoast' | 'rankmath' | 'aioseo' | null;
export type Severity = 'high' | 'medium' | 'low' | 'info';
export type Impact = 'high' | 'medium' | 'low';
export type Effort = 'low' | 'medium' | 'high';
export type Bucket = 'quick' | 'week' | 'strategic';
export type IssueCategory =
  | 'crawl'
  | 'index'
  | 'content'
  | 'links'
  | 'media'
  | 'schema'
  | 'social'
  | 'aio'
  | 'performance'
  | 'keywords';

export interface Project {
  id: string;
  name: string;
  url: string;
  platform: Platform;
  competitors: string[];
  targetKeywords: string[];
  country: string;
  gscProperty: string;
  createdAt: string;
  updatedAt: string;
}

export interface Settings {
  apiPort: number;
  apiToken: string;
  outboxDir: string;
  maxPages: number;
  delayMs: number;
  xaiModel: string;
  ollamaUrl: string;
  ollamaModel: string;
  userAgent: string;
}

export interface Progress {
  phase: string;
  message: string;
  current?: number;
  total?: number;
  /** Remaining time estimated from pages left and the pause between requests. */
  etaMs?: number;
}

export interface Heading {
  level: number;
  text: string;
}

export interface JsonLdBlock {
  ok: boolean;
  types: string[];
  errors: string[];
}

export interface CrawledPage {
  url: string;
  status: number;
  contentType: string;
  redirectChain: { url: string; status: number }[];
  depth: number | null;
  fromSitemap: boolean;
  indexable: boolean;
  /** True when the response was 403, 429, or a firewall challenge rather than the page. */
  securityBlock?: boolean;
  title: string;
  titleLength: number;
  metaDescription: string;
  metaLength: number;
  robotsMeta: string;
  canonical: string;
  hreflang: { lang: string; href: string }[];
  headings: Heading[];
  h1s: string[];
  wordCount: number;
  textSample: string;
  simhash: string;
  images: { src: string; alt: string | null; width: string; height: string }[];
  imageByteFlags: { src: string; bytes: number }[];
  jsonld: JsonLdBlock[];
  schemaTypes: string[];
  openGraph: { title: string; description: string; image: string; url: string; type: string };
  viewport: boolean;
  https: boolean;
  mixedContent: { url: string; tag: string }[];
  internalLinks: string[];
  externalLinks: { url: string; text: string }[];
  citationDomains: string[];
  inlinks: number;
  dates: { published?: string; modified?: string };
  author: string;
  brandNames?: string[];
  generator: string;
  seoPlugin: SeoPlugin;
  wordpress: boolean;
  answerPassages: string[];
  questionHeadings: string[];
  xRobots: string;
}

export interface Issue {
  id: string;
  code: string;
  category: IssueCategory;
  severity: Severity;
  title: string;
  detail: string;
  urls: string[];
}

export interface Action {
  id: string;
  code: string;
  category: IssueCategory;
  title: string;
  impact: Impact;
  effort: Effort;
  bucket: Bucket;
  affectedUrls: string[];
  affectedCount: number;
  howToFix: string;
  evidence: string;
}

export interface PageSummary {
  url: string;
  status: number;
  depth: number | null;
  title: string;
  metaDescription: string;
  h1: string;
  wordCount: number;
  indexable: boolean;
  canonical: string;
  technicalScore: number;
  aioScore: number;
  codes: string[];
  inlinks: number;
  schemaTypes: string[];
  questionHeadings: string[];
}

export interface AioPage {
  url: string;
  score: number;
  missing: string[];
}

export interface AioCrawler {
  bot: string;
  status: 'allowed' | 'blocked' | 'inherits';
  detail: string;
}

export interface AioReport {
  siteScore: number;
  llmsTxt: { url: string; found: boolean; quality: 'missing' | 'thin' | 'ok'; excerpt: string };
  aiCrawlers: AioCrawler[];
  pages: AioPage[];
  siteSignals: { key: string; ok: boolean; note: string }[];
}

export interface Suggestion {
  text: string;
  source: 'google' | 'bing';
  from: string;
  kind: 'seed' | 'question' | 'alphabet';
}

export interface SerpResult {
  position: number;
  url: string;
  domain: string;
  title: string;
  pageType: 'home' | 'article' | 'category' | 'forum' | 'video' | 'other';
}

export interface SerpSnapshot {
  keyword: string;
  source: 'bing' | 'duckduckgo' | 'startpage' | 'mojeek' | 'google' | 'none';
  results: SerpResult[];
  related: string[];
  paa: string[];
  error?: string;
}

export interface DifficultyEstimate {
  keyword: string;
  score: number | null;
  band: 'easier' | 'mixed' | 'harder' | 'unknown';
  reasons: string[];
  source: string;
  estimate: true;
  youAppear: boolean;
}

export interface TrendsResult {
  available: boolean;
  keyword: string;
  reason?: string;
  points: { date: string; value: number }[];
  related: string[];
}

export interface CompetitorHint {
  domain: string;
  appearances: number;
  sampleUrls: string[];
}

export interface KeywordReport {
  seeds: string[];
  suggestions: Suggestion[];
  questions: string[];
  serps: SerpSnapshot[];
  difficulty: DifficultyEstimate[];
  trends: TrendsResult;
  competitors: CompetitorHint[];
  platforms: string[];
  targets: { keyword: string; url: string | null; label: string }[];
  notes: string[];
}

export interface TopicGap {
  phrase: string;
  competitorCount: number;
  yourCount: number;
  exampleUrl?: string;
}

export interface MergeSuggestion {
  keep: string;
  redirect: string;
  why: string;
}

export interface GapReport {
  topics: TopicGap[];
  questions: { question: string; source: string; covered: boolean }[];
  cannibalization: { keyword: string; urls: string[] }[];
  merges: MergeSuggestion[];
  notes: string[];
}

export interface MentionPage {
  url: string;
  title: string;
  domain: string;
  verified: boolean;
  anchor?: string;
  rel?: string;
  checkedAt?: string;
}

export interface LinkedFile {
  url: string;
  contentType: string;
  linkedFrom: string[];
}

export interface BacklinkReport {
  partial: true;
  commonCrawl: { index: string | null; capturedUrls: number; sample: string[]; error?: string };
  mentions: { query: string; source: string; pages: MentionPage[]; error?: string };
  referringDomains: { domain: string; verified: boolean; exampleUrl: string; anchor?: string; rel?: string; checkedAt?: string }[];
  brandMentions: { url: string; title: string; domain: string; checkedAt: string }[];
  linkOpportunities: { url: string; title: string; query: string }[];
  outbound: { domain: string; count: number }[];
  notes: string[];
}

export interface PsiResult {
  url: string;
  strategy: 'mobile';
  score: number | null;
  lcpMs: number | null;
  cls: number | null;
  inpMs: number | null;
  source: 'field' | 'lab' | 'none';
  error?: string;
  keyless: boolean;
}

export interface GscRow {
  query: string;
  page: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscReport {
  property: string;
  startDate: string;
  endDate: string;
  rows: GscRow[];
  striking: GscRow[];
  error?: string;
}

export interface TitleIdea {
  url: string;
  current: string;
  proposed: string;
  why: string;
}

export interface MetaIdea {
  url: string;
  current: string;
  proposed: string;
}

export interface FaqIdea {
  pageUrl: string;
  question: string;
  answerGuidance: string;
}

export interface BriefIdea {
  topic: string;
  why: string;
  outline: string[];
}

export interface LinkIdea {
  from: string;
  to: string;
  anchor: string;
  why: string;
}

export interface Ideas {
  source: 'rules' | 'ollama' | 'xai';
  titles: TitleIdea[];
  metas: MetaIdea[];
  faqs: FaqIdea[];
  briefs: BriefIdea[];
  internalLinks: LinkIdea[];
  llmsTxtDraft: string;
  notes: string[];
}

export interface CompareResult {
  previousAt: string;
  technical: number;
  aio: number;
  overall: number;
  resolved: string[];
  appeared: string[];
  pageCountDelta: number;
}

export interface AuditReport {
  version: 1;
  id: string;
  projectId: string;
  crawledAt: string;
  finishedAt: string;
  site: {
    name: string;
    url: string;
    host: string;
    platform: Platform;
    seoPlugin: SeoPlugin;
    wordpress: boolean;
  };
  scores: { technical: number; aio: number; overall: number };
  pages: PageSummary[];
  issues: Issue[];
  actions: Action[];
  aio: AioReport;
  keywords: KeywordReport;
  gaps: GapReport;
  backlinks: BacklinkReport;
  performance: PsiResult[];
  gsc: GscReport | null;
  ideas: Ideas;
  compare: CompareResult | null;
  notes: string[];
  linkedFiles: LinkedFile[];
  crawl: {
    pagesCrawled: number;
    maxPages: number;
    delayMs: number;
    robotsFound: boolean;
    sitemapFound: boolean;
    sitemapCount: number;
    llmsFound: boolean;
    blockedCount: number;
  };
}

export interface AuditState {
  id: string;
  projectId: string;
  status: 'running' | 'complete' | 'failed' | 'cancelled';
  startedAt: string;
  finishedAt?: string;
  error?: string;
  progress: Progress;
  report?: AuditReport;
}
