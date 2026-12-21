export interface TaskListQuery {
  status?: string;
  groupId?: string;
  search?: string;
  page: number;
  pageSize: number;
  sort: 'updated_desc' | 'created_desc' | 'due_asc' | 'priority_desc';
}

export interface ArchiveListQuery {
  status: 'all' | 'retained' | 'archived' | 'failed';
  groupId?: string;
  search?: string;
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
  sort: 'completed_desc' | 'completed_asc' | 'title_asc';
}

export interface RunsQuery {
  jobType?: string;
  status?: string;
  page: number;
  pageSize: number;
}
