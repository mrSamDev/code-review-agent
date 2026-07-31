
export type FileType = "php" | "vue" | "ts" | "js" | "css" | "json" | "other";

export interface DiffLine {
  type: "add" | "remove" | "context";
  content: string;
  lineNumber: number;
}

export interface DiffHunk {
  header: string;
  newStart: number;
  lines: DiffLine[];
}

export interface DiffChunk {
  filePath: string;
  fileType: FileType;
  isNew: boolean;
  isDeleted: boolean;
  hunks: DiffHunk[];
  raw: string;
}


