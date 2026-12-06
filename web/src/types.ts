export interface CourseFile {
  rel_path: string;
  abs_path: string;
  name: string;
  stem: string;
  ext: string;
  group: string;
  size_mb: number;
  status: 'todo' | 'learning' | 'mastered';
  last_page: number;
  total_pages: number;
}

export interface CourseItem {
  name: string;
  display_name: string;
  file_count: number;
  mastered_count: number;
  learning_count: number;
  files: CourseFile[];
}

export interface CourseCatalog {
  root: string;
  courses: CourseItem[];
  total_files: number;
}

export interface RenderedPage {
  file_name: string;
  abs_path: string;
  total_pages: number;
  page: number;
  text: string;
  image_path: string;
  image_data_url: string;
  mode: 'pdf' | 'pptx_rendered' | 'pptx_text' | 'markdown' | 'text';
}

export interface StudyModule {
  index: number;
  title: string;
  start_page: number;
  end_page: number;
  page_count: number;
  goal?: string;
  summary?: string;
  key_points?: string[];
  key_pages?: number[];
}

export interface SavedModulesResponse {
  rel_path: string;
  has_modules: boolean;
  modules: StudyModule[];
  done_indices: number[];
}

export interface MistakeCard {
  id: string;
  course: string;
  title: string;
  question_md: string;
  answer_md: string;
  reason_tag: string;
  source_file: string;
  source_page: number;
  image_rel: string;
  image_data_url: string;
  stage: number;
  next_review_date: string;
  review_count: number;
  created_at: string;
  updated_at: string;
}

export interface StudyNote {
  id: string;
  course: string;
  title: string;
  source_file: string;
  source_page: number;
  content_md: string;
  file_rel: string;
  created_at: string;
  updated_at: string;
}

export interface ExamItem {
  id: string;
  course: string;
  title: string;
  exam_date: string;
  note: string;
  days_left: number;
}

export interface PomodoroStats {
  today_minutes: number;
  week_minutes: number;
  total_sessions: number;
}

export type TeachingModeKey = 'intuition' | 'story' | 'exam' | 'socratic';

export interface UiSyncEvent {
  seq: number;
  action?: string;
  file_path?: string;
  page?: number;
  tab?: string;
  view_mode?: string;
  message?: string;
  ts?: string;
}

export interface SyncPollResponse {
  changed: boolean;
  seq: number;
  event?: UiSyncEvent;
}

export interface BootstrapPayload {
  app_title: string;
  catalog: CourseCatalog;
  courseware_root?: string;
  recent_roots?: string[];
  teaching_mode?: TeachingModeKey;
  sync_seq?: number;
  mistakes: MistakeCard[];
  due_count: number;
  notes: StudyNote[];
  exams: ExamItem[];
  pomodoro: PomodoroStats;
  initial_view: {
    tab: string;
    file: string;
    page: number;
  };
  data_dir: string;
}
