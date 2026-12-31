import { PdfToImagesTool } from "@/views/PdfTool";
import { ToolPage, toolMetadata } from "@/views/ToolPage";

export const metadata = toolMetadata("pdf-to-images");

export default function Page() {
  return (
    <ToolPage slug="pdf-to-images">
      <PdfToImagesTool />
    </ToolPage>
  );
}
