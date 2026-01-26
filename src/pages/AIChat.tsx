import { useState, useCallback } from 'react';
import { Bot, Menu } from 'lucide-react';
import { ChatAssistant } from '@/components/ChatAssistant';
import { ChatHistorySidebar } from '@/components/ChatHistorySidebar';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { Button } from '@/components/ui/button';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';

function AIChatContent() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessionKey, setSessionKey] = useState(0); // Force re-render on new chat
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const handleNewChat = useCallback(() => {
    setActiveSessionId(null);
    setSessionKey((prev) => prev + 1);
  }, []);

  const handleSessionSelect = useCallback((sessionId: string | null) => {
    setActiveSessionId(sessionId);
    setSessionKey((prev) => prev + 1);
    setMobileSidebarOpen(false);
  }, []);

  const handleSessionCreated = useCallback((sessionId: string) => {
    setActiveSessionId(sessionId);
    queryClient.invalidateQueries({ queryKey: ['chat-sessions'] });
  }, [queryClient]);

  return (
    <div className="flex h-[calc(100vh-4rem)] overflow-hidden">
      {/* Desktop Sidebar */}
      <div className="hidden md:block">
        <ChatHistorySidebar
          activeSessionId={activeSessionId}
          onSessionSelect={handleSessionSelect}
          onNewChat={handleNewChat}
          isCollapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        />
      </div>

      {/* Mobile Sidebar Overlay */}
      {mobileSidebarOpen && (
        <>
          <div
            className="fixed inset-0 bg-black/50 z-40 md:hidden"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 z-50 md:hidden">
            <ChatHistorySidebar
              activeSessionId={activeSessionId}
              onSessionSelect={handleSessionSelect}
              onNewChat={handleNewChat}
            />
          </div>
        </>
      )}

      {/* Main Chat Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Header */}
        <div className="px-4 py-3 border-b flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            onClick={() => setMobileSidebarOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </Button>
          <div className="p-2 bg-primary/10 rounded-xl">
            <Bot className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h1 className="text-lg font-semibold">{t('ai_assistant_chat')}</h1>
            <p className="text-xs text-muted-foreground">
              {t('ai_assistant_description')}
            </p>
          </div>
        </div>

        {/* Chat Interface */}
        <div className="flex-1 overflow-hidden">
          <ChatAssistant
            key={sessionKey}
            projectId="global"
            sessionId={activeSessionId}
            onSessionCreated={handleSessionCreated}
          />
        </div>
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
