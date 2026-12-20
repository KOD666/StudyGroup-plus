export interface ChunkSourceMeta {
  assetId: string;
  groupId: string;
  title: string;
}

export interface DocumentChunkInput {
  assetId: string;
  groupId: string;
  title: string;
  section: string;
  pageStart: number | null;
  pageEnd: number | null;
  chunkIndex: number;
  content: string;
  tokenEstimate: number;
}

export interface PageTextInput {
  pageNumber: number;
  text: string;
}
