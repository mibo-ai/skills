# Images and video in traces

Long form: https://docs.mibo-ai.com/guides/media-in-traces/ . Read this only when the agent sends or receives images or video.

## Message parts

Mibo reads media from the `parts` array of each message in `gen_ai.input.messages` and `gen_ai.output.messages`.

| Part type | Fields |
| --- | --- |
| `blob` | `modality`, optional `mime_type`, and `content` as base64 text |
| `uri` | `modality` and `uri` |
| `file` | `modality` and a file reference |

`modality` is `image`, `video`, `audio` or `document`. Mibo decides what a file is from its bytes, so a wrong declared type changes nothing. A JSON array of numbers is not media.

## Which sources map

| Source | Maps to media parts |
| --- | --- |
| Native GenAI message parts | Yes |
| OpenInference media on messages | Yes |
| Vercel AI SDK image and file parts | Yes. Inline content becomes a blob. A URL becomes a uri. |
| LangChain image blocks | Yes |
| LangSmith `image_url` blocks and Anthropic image sources | Yes |
| OpenLLMetry legacy JSON-string messages | No |
| OpenInference span-level image attributes | No |

## Limits

- Shown in the trace: PNG, JPEG, GIF and WebP images up to 5 MB decoded, and MP4 or WebM video up to 10 MB. SVG, AVIF and HEIC show a placeholder.
- Audio and documents are identified and not shown or judged.
- The request size limit of 10 MB covers the whole export. Large inline media can pass it, so prefer a URL part for large files and lower the batch size.
- Image bytes are stored and can contain personal data. Tell the user before turning media capture on.
