import { memo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

function CodeBlock({ children }: { children: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  const text = extractText(children);

  return (
    <div className="group relative my-3 overflow-hidden rounded-lg border border-border bg-sidebar">
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        className="absolute right-2 top-2 z-10 inline-flex items-center gap-1 rounded-md bg-background/80 px-2 py-1 text-xs text-foreground opacity-0 transition group-hover:opacity-100 focus:opacity-100"
      >
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
        {copied ? "Copied" : "Copy code"}
      </button>
      <pre className="max-w-full overflow-x-auto p-4 text-xs leading-relaxed text-sidebar-foreground">
        {children}
      </pre>
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractText(node: any): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (node.props) return extractText(node.props.children);
  return "";
}

export const Markdown = memo(function Markdown({ content }: { content: string }) {
  return (
    <div className="text-sm leading-relaxed [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: (p) => <h1 className="mb-2 mt-4 text-lg font-semibold" {...p} />,
          h2: (p) => <h2 className="mb-2 mt-4 text-base font-semibold" {...p} />,
          h3: (p) => <h3 className="mb-2 mt-3 text-sm font-semibold" {...p} />,
          p: (p) => <p className="my-2 whitespace-pre-wrap" {...p} />,
          ul: (p) => <ul className="my-2 list-disc space-y-1 pl-5" {...p} />,
          ol: (p) => <ol className="my-2 list-decimal space-y-1 pl-5" {...p} />,
          blockquote: (p) => (
            <blockquote className="my-3 border-l-2 border-accent pl-3 italic opacity-90" {...p} />
          ),
          a: (p) => (
            <a
              className="text-accent underline underline-offset-2"
              target="_blank"
              rel="noreferrer noopener"
              {...p}
            />
          ),
          table: (p) => (
            <div className="my-3 w-full overflow-x-auto">
              <table className="w-full border-collapse text-xs" {...p} />
            </div>
          ),
          th: (p) => <th className="border border-border px-2 py-1 text-left font-semibold" {...p} />,
          td: (p) => <td className="border border-border px-2 py-1 align-top" {...p} />,
          code: ({ className, ...props }) => (
            <code
              className={cn(
                className?.includes("language-")
                  ? "block font-mono"
                  : "rounded bg-muted px-1 py-0.5 font-mono text-[0.8em]",
                className,
              )}
              {...props}
            />
          ),
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
});
