export type ToolSlug = "compress-image" | "resize-image" | "images-to-pdf" | "pdf-to-images" | "compress-pdf";

export interface Tool {
  slug: ToolSlug;
  group: "image" | "pdf";
  name: string;
  summary: string;
  /** Extra words people may search for. */
  keywords: string;
  metaTitle: string;
  metaDescription: string;
  steps: string[];
  faqs: { question: string; answer: string }[];
}

export const TOOLS: Tool[] = [
  {
    slug: "compress-image",
    group: "image",
    name: "Compress image to KB",
    summary: "Bring a photo or signature under the KB limit your form asks for.",
    keywords: "reduce photo size 20kb 50kb 100kb 200kb signature jpg jpeg png smaller",
    metaTitle: "Compress image to 20 KB, 50 KB or 100 KB",
    metaDescription:
      "Reduce a photo or signature to the exact KB limit of an online application form. Free, no login, no watermark, and the file stays on your device.",
    steps: [
      "Choose your photo or signature.",
      "Enter the largest size the form allows, in KB. Add the smallest size if the form gives one.",
      "Tap Compress, check the preview, then download.",
    ],
    faqs: [
      {
        question: "Why is the result a little under the limit I typed?",
        answer:
          "Some websites count 1 KB as 1000 bytes and others as 1024. We aim for the stricter one, so your file is accepted either way.",
      },
      {
        question: "Will my photo look worse?",
        answer:
          "We lower the JPG quality first and reduce the width and height only if that is not enough. A very small limit, such as 10 KB, will always lose some detail.",
      },
    ],
  },
  {
    slug: "resize-image",
    group: "image",
    name: "Resize image",
    summary: "Set the exact width and height in px, cm, mm or inches, with DPI.",
    keywords: "passport photo dimensions 3.5 4.5 cm pixels width height dpi inch mm signature size",
    metaTitle: "Resize photo in cm, mm, inch or pixels with DPI",
    metaDescription:
      "Resize a photo or signature to an exact width and height in cm, mm, inches or pixels, set the DPI and stay within a KB limit. Free, with no login.",
    steps: [
      "Choose your photo or signature.",
      "Type the width and height from your form, and pick the unit and DPI.",
      "Add the KB limit if there is one, tap Resize, then download.",
    ],
    faqs: [
      {
        question: "Which DPI should I use?",
        answer:
          "Use the DPI written in your form. If it gives the size in cm but no DPI, 200 or 300 is common for print. If it gives the size in pixels, DPI does not change the picture.",
      },
      {
        question: "What if my photo has a different shape from the size I need?",
        answer:
          "Fill trims the edges, Fit adds white space around the photo, and Stretch changes its proportions. Avoid Stretch for faces.",
      },
    ],
  },
  {
    slug: "images-to-pdf",
    group: "pdf",
    name: "Images to PDF",
    summary: "Combine photos of certificates and marksheets into one PDF.",
    keywords: "jpg to pdf png photo scan certificate marksheet combine join a4",
    metaTitle: "JPG to PDF: combine certificate photos into one PDF",
    metaDescription:
      "Turn photos of certificates and marksheets into one PDF. Reorder and rotate pages and choose A4 or fit to image. Free, with no login or watermark.",
    steps: [
      "Choose one or more pictures.",
      "Put them in order and turn any that are sideways.",
      "Pick the page size, tap Create PDF, then download.",
    ],
    faqs: [
      {
        question: "Should I choose A4 or Fit to image?",
        answer:
          "Choose A4 if the document will be printed or the form asks for A4. Choose Fit to image to avoid white space around each picture.",
      },
      {
        question: "The PDF is larger than the form allows. What can I do?",
        answer: "Use Standard quality here, then run the PDF through our Compress PDF tool with the form's KB limit.",
      },
    ],
  },
  {
    slug: "pdf-to-images",
    group: "pdf",
    name: "PDF to JPG or PNG",
    summary: "Save PDF pages as pictures. Several pages download as one ZIP.",
    keywords: "pdf to jpg png convert picture page extract zip",
    metaTitle: "PDF to JPG or PNG converter",
    metaDescription:
      "Convert PDF pages to JPG or PNG pictures. Pick the pages and resolution, and download several pages as one ZIP. Free, and the file stays on your device.",
    steps: [
      "Choose a PDF.",
      "Pick JPG or PNG, the resolution, and the pages you need.",
      "Tap Convert, then download the picture or ZIP.",
    ],
    faqs: [
      {
        question: "Should I choose JPG or PNG?",
        answer:
          "JPG files are smaller and accepted by most forms. PNG keeps text and line drawings sharper, but the files are larger.",
      },
      {
        question: "Can I convert a password-protected PDF?",
        answer: "Not here. Open it with its password, print or save it as a new PDF without one, then convert that copy.",
      },
    ],
  },
  {
    slug: "compress-pdf",
    group: "pdf",
    name: "Compress PDF",
    summary: "Make a PDF smaller, or bring it under a KB limit.",
    keywords: "reduce pdf size 100kb 200kb 300kb 500kb 1mb smaller certificate",
    metaTitle: "Compress PDF to 100 KB, 200 KB or 500 KB",
    metaDescription:
      "Reduce a PDF's size or bring it under the KB limit of an online form. Text stays selectable whenever possible. Free, with no login or watermark.",
    steps: [
      "Choose a PDF.",
      "Pick a compression level, or enter the KB limit from your form.",
      "Tap Compress, then download the smaller PDF.",
    ],
    faqs: [
      {
        question: "Will I still be able to select the text?",
        answer:
          "With a compression level, yes. With a KB limit, we first shrink only the pictures inside the PDF. If that is not enough, pages are turned into images and the text can no longer be selected. The result tells you which happened.",
      },
      {
        question: "Can I compress a digitally signed PDF?",
        answer:
          "Changing a signed PDF breaks its digital signature. If a form needs the signed file, upload the original.",
      },
    ],
  },
];

export function getTool(slug: ToolSlug): Tool {
  return TOOLS.find((tool) => tool.slug === slug)!;
}

export function searchWords(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/** Tools whose text contains every word of the query. An empty query matches all of them. */
export function searchTools(query: string): Tool[] {
  const words = searchWords(query);
  return TOOLS.filter((tool) => {
    const text = `${tool.name} ${tool.summary} ${tool.keywords}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
