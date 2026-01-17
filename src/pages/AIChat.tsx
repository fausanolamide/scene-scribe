import { Bot } from "lucide-react";
import { ChatAssistant } from "@/components/ChatAssistant";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { useTranslation } from "react-i18next";

function AIChatContent() {
  const { t } = useTranslation();

  return (
    <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col">
      {/* Compact Header */}
      <div className="mb-4 flex items-center gap-3">
        <div className="p-2.5 bg-primary/10 rounded-xl">
          <Bot className="h-7 w-7 text-primary" />
        </div>
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold">{t("ai_assistant_chat")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("ai_assistant_description")}
          </p>
        </div>
      </div>

      {/* Full-width Chat Interface */}
      <div className="flex-1">
        <ChatAssistant projectId="global" />
      </div>
    </div>
  );
}

export default function AIChat() {
  return (
    <ProtectedRoute>
      <AIChatContent />
    </ProtectedRoute>
  );
}
