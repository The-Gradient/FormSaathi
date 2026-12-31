import { CompressPdfTool } from "@/views/PdfTool";
import { ToolPage, toolMetadata } from "@/views/ToolPage";

export const metadata = toolMetadata("compress-pdf");

export default function Page() {
  return (
    <ToolPage slug="compress-pdf">
      <CompressPdfTool />
    </ToolPage>
  );
}
