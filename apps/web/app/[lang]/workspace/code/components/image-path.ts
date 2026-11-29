export const isPreviewableImage = (path: string) => /\.(png|jpe?g|gif|webp|svg)$/i.test(path);
export const codeImageUrl = (path: string) => `/api/mega/code-image?${new URLSearchParams({ path }).toString()}`;
