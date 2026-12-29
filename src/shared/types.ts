export type RunStatus = 'pending' | 'approved' | 'rejected';

export type SortField = 'overall_index' | 'tpc1c_score' | 'created_at' | 'physical_cores';
export type SortDirection = 'asc' | 'desc';

export interface BenchmarkSystemPassport {
  Процессор?: string;
  CPU?: string;
  ФизическихЯдер?: number;
  ЛогическихЯдер?: number;
  ЯдерФизических?: number;
  ЯдерЛогических?: number;
  ОперативнаяПамятьМБ?: number;
  ПамятьМБ?: number;
  ВерсияПлатформы?: string;
  ОС?: string;
  СУБД?: string;
  РежимИБ?: string;
  [key: string]: unknown;
}

export interface BenchmarkResultItem {
  Код?: string;
  Имя?: string;
  Тест?: string;
  Категория?: string;
  Значение?: number;
  Индекс?: number;
  ДлительностьМс?: number;
  Единица?: string;
  [key: string]: unknown;
}

export interface BenchmarkPayloadV1 {
  СхемаОбмена: 'BenchmarkRun/1';
  ИдентификаторПрогона: string;
  СтатусПрогона?: string;
  НачалоUtc?: string;
  КонецUtc?: string;
  Профиль?: string;
  РежимИБ?: string;
  СУБД?: string;
  ВерсияПлатформы?: string;
  ОбщийИндекс?: number;
  TPC1C?: number | null;
  Результаты: BenchmarkResultItem[];
  ПаспортаСистем?: {
    Сервер?: BenchmarkSystemPassport;
    Клиент?: BenchmarkSystemPassport;
    [key: string]: unknown;
  };
  ДиагностикаГостя?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SubmitRunSummary {
  db_mode?: string;
  dbms?: string;
  platform_version?: string;
  profile?: string;
  cpu_model?: string;
  physical_cores?: number;
  logical_cores?: number;
  memory_mb?: number;
  overall_index?: number;
  tpc1c_score?: number | null;
}

export interface SubmitRunRequest {
  author_id: string;
  note?: string;
  summary?: SubmitRunSummary;
  payload: BenchmarkPayloadV1;
}

/**
 * Lightweight benchmark run record returned by GET /api/runs (no payload_json).
 */
export interface BenchmarkRunCard {
  id: string;
  author_id: string;
  note: string | null;
  status: RunStatus;
  rejection_reason: string | null;
  created_at: string;
  approved_at: string | null;
  approved_by: string | null;
  db_mode: string;
  dbms: string;
  platform_version: string;
  profile: string;
  cpu_model: string;
  physical_cores: number;
  logical_cores: number;
  memory_mb: number;
  overall_index: number;
  tpc1c_score: number | null;
  chunk_count?: number;
  payload_bytes?: number;
  schema_version?: string;
  results_count?: number;
  is_reference?: boolean;
}

export interface BenchmarkRunEnvelope {
  meta: BenchmarkRunCard;
  payload: BenchmarkPayloadV1;
  payload_bytes: number;
}

export interface RunQueryFilters {
  status?: RunStatus | 'all';
  db_mode?: string;
  dbms?: string;
  profile?: string;
  author_id?: string;
  platform_version?: string;
  min_cores?: number;
  search?: string;
  sort_by?: SortField;
  sort_dir?: SortDirection;
  limit?: number;
  offset?: number;
}

export interface RunCatalogFacets {
  db_modes: string[];
  dbms_list: string[];
  profiles: string[];
  platform_versions: string[];
}

export interface RunListResponse {
  items: BenchmarkRunCard[];
  total: number;
  limit: number;
  offset: number;
  facets: RunCatalogFacets;
}

export interface AuthMeResponse {
  authenticated: boolean;
  email: string | null;
  isAdmin: boolean;
}
