import type { Components } from "react-markdown";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const components: Components = {
  h1: ({ children }) => (
    <h1 className="mt-4 mb-2 text-lg font-semibold tracking-tight first:mt-0">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-4 mb-2 text-base font-semibold tracking-tight first:mt-0">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-3 mb-1.5 text-sm font-semibold first:mt-0">{children}</h3>
  ),
  h4: ({ children }) => <h4 className="mt-3 mb-1 text-sm font-semibold first:mt-0">{children}</h4>,
  h5: ({ children }) => (
    <h5 className="text-muted-foreground mt-3 mb-1 text-xs font-semibold tracking-wide uppercase">
      {children}
    </h5>
  ),
  h6: ({ children }) => (
    <h6 className="text-muted-foreground mt-3 mb-1 text-xs font-semibold tracking-wide uppercase">
      {children}
    </h6>
  ),
  p: ({ children }) => (
    <p className="my-1.5 leading-relaxed break-words first:mt-0 last:mb-0">{children}</p>
  ),
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  del: ({ children }) => <del className="line-through opacity-70">{children}</del>,
  ul: ({ children }) => (
    <ul className="marker:text-muted-foreground my-1.5 list-disc space-y-1 pl-5">{children}</ul>
  ),
  ol: ({ children, start }) => (
    <ol start={start} className="marker:text-muted-foreground my-1.5 list-decimal space-y-1 pl-5">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-0.5">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="border-primary/40 text-muted-foreground my-2 border-l-2 pl-3 italic">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="border-border my-3" />,
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="break-words text-sky-600 underline underline-offset-2 dark:text-sky-400"
    >
      {children}
    </a>
  ),
  code: ({ children, className }) => {
    const isBlock = typeof className === "string" && className.includes("language-");
    return (
      <code
        className={
          isBlock ? "font-mono text-xs" : "bg-muted rounded px-1 py-0.5 font-mono text-[0.85em]"
        }
      >
        {children}
      </code>
    );
  },
  pre: ({ children }) => (
    <pre className="bg-muted/60 my-2 overflow-x-auto rounded-lg border p-3 text-xs leading-relaxed">
      {children}
    </pre>
  ),
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto">
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-muted/50">{children}</thead>,
  th: ({ children }) => <th className="border px-2 py-1 text-left font-semibold">{children}</th>,
  td: ({ children }) => <td className="border px-2 py-1 align-top">{children}</td>,
  img: ({ src, alt }) => (
    <img src={src} alt={alt ?? ""} className="my-2 max-w-full rounded-lg" loading="lazy" />
  ),
};

export function MarkdownContent({ children }: { children: string }) {
  return (
    <div className="text-sm leading-relaxed break-words">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
