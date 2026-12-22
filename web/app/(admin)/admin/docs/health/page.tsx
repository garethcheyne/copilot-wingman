"use client";

import {
  CodeBlock,
  DocsHeader,
  EndpointCard,
  PROXY_URL,
  SectionLabel,
} from "@/components/docs/parts";

export default function HealthDocsPage() {
  return (
    <div className="space-y-6">
      <DocsHeader
        title="Health"
        highlight="Endpoint"
        description="Liveness check for load balancers and uptime monitors. No auth required, so it reports only whether Wingman can serve requests; connection details are in Admin → Connection."
      />

      <EndpointCard
        method="GET"
        path="/health"
        description="Returns 200 when the database and the GitHub Copilot connection are up; 503 otherwise. Cached for up to 5 minutes."
      >
        <div className="space-y-2">
          <SectionLabel>Example · curl</SectionLabel>
          <CodeBlock code={`curl ${PROXY_URL}/health`} />
        </div>

        <div className="space-y-2">
          <SectionLabel>Response · Up (200)</SectionLabel>
          <CodeBlock language="json" code={`{ "status": "ok" }`} />
        </div>

        <div className="space-y-2">
          <SectionLabel>Response · Down (503)</SectionLabel>
          <CodeBlock language="json" code={`{ "status": "unavailable" }`} />
        </div>
      </EndpointCard>
    </div>
  );
}
