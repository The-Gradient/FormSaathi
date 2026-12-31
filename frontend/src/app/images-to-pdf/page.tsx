import { ImagesToPdfTool } from "@/views/ImagesToPdfTool";
import { ToolPage, toolMetadata } from "@/views/ToolPage";

export const metadata = toolMetadata("images-to-pdf");

export default function Page() {
  return (
    <ToolPage slug="images-to-pdf">
      <ImagesToPdfTool />
    </ToolPage>
  );
}
