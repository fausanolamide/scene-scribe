import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { 
  MessageSquarePlus, 
  MessageSquare, 
  Trash2, 
  ChevronLeft,
  ChevronRight,
  Loader2
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

interface ChatSession {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  project_id: string | null;
}

interface ChatHistorySidebarProps {
  activeSessionId: string | null;
  onSessionSelect: (sessionId: string | null) => void;
  onNewChat: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function ChatHistorySidebar({
  activeSessionId,
  onSessionSelect,
  onNewChat,
  isCollapsed = false,
  onToggleCollapse,
}: ChatHistorySidebarProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [hoveredSession, setHoveredSession] = useState<string | null>(null);

  // Fetch user's chat sessions
  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ['chat-sessions', user?.id],
    queryFn: async () => {
      if (!user) return [];
      const { data, error } = await supabase
        .from('chat_sessions')
        .select('*')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false });
      if (error) throw error;
      return data as ChatSession[];
    },
    enabled: !!user,
  });

  // Delete session mutation
  const deleteSessionMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      const { error } = await supabase
        .from('chat_sessions')
        .delete()
        .eq('id', sessionId);
      if (error) throw error;
    },
    onSuccess: (_, deletedId) => {
      queryClient.invalidateQueries({ queryKey: ['chat-sessions'] });
      if (activeSessionId === deletedId) {
        onSessionSelect(null);
      }
      toast.success('Chat deleted');
    },
    onError: () => {
      toast.error('Failed to delete chat');
    },
  });

  // Group sessions by date
  const groupedSessions = groupSessionsByDate(sessions);

  if (isCollapsed) {
    return (
      <div className="w-12 border-r bg-muted/30 flex flex-col items-center py-4 gap-2">
        <Button
          variant="ghost"
          size="icon"
          onClick={onToggleCollapse}
          className="mb-2"
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={onNewChat}
          title="New chat"
        >
          <MessageSquarePlus className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className="w-64 border-r bg-muted/30 flex flex-col h-full">
      {/* Header */}
      <div className="p-3 border-b flex items-center justify-between">
        <Button
          variant="outline"
          size="sm"
          onClick={onNewChat}
          className="flex-1 mr-2 gap-2"
        >
          <MessageSquarePlus className="h-4 w-4" />
          New chat
        </Button>
        {onToggleCollapse && (
          <Button variant="ghost" size="icon" onClick={onToggleCollapse}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Sessions List */}
      <ScrollArea className="flex-1">
        <div className="p-2">
          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : sessions.length === 0 ? (
            <div className="text-center py-8 px-4">
              <MessageSquare className="h-8 w-8 mx-auto mb-2 text-muted-foreground/50" />
              <p className="text-sm text-muted-foreground">No chats yet</p>
              <p className="text-xs text-muted-foreground/70 mt-1">
                Start a new conversation
              </p>
            </div>
          ) : (
            Object.entries(groupedSessions).map(([group, groupSessions]) => (
              <div key={group} className="mb-4">
                <h3 className="text-xs font-medium text-muted-foreground px-2 mb-1">
                  {group}
                </h3>
                <div className="space-y-0.5">
                  {groupSessions.map((session) => (
                    <div
                      key={session.id}
                      className={cn(
                        'group relative flex items-center gap-2 px-2 py-2 rounded-md cursor-pointer transition-colors',
                        activeSessionId === session.id
                          ? 'bg-primary/10 text-primary'
                          : 'hover:bg-muted'
                      )}
                      onClick={() => onSessionSelect(session.id)}
                      onMouseEnter={() => setHoveredSession(session.id)}
                      onMouseLeave={() => setHoveredSession(null)}
                    >
                      <MessageSquare className="h-4 w-4 shrink-0" />
                      <span className="text-sm truncate flex-1">
                        {session.title}
                      </span>
                      {hoveredSession === session.id && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteSessionMutation.mutate(session.id);
                          }}
                        >
                          <Trash2 className="h-3 w-3 text-destructive" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

// Helper to group sessions by date
function groupSessionsByDate(sessions: ChatSession[]): Record<string, ChatSession[]> {
  const groups: Record<string, ChatSession[]> = {};
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  const lastWeek = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);

  sessions.forEach((session) => {
    const sessionDate = new Date(session.updated_at);
    const sessionDay = new Date(sessionDate.getFullYear(), sessionDate.getMonth(), sessionDate.getDate());

    let group: string;
    if (sessionDay >= today) {
      group = 'Today';
    } else if (sessionDay >= yesterday) {
      group = 'Yesterday';
    } else if (sessionDay >= lastWeek) {
      group = 'Previous 7 days';
    } else {
      group = sessionDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }

    if (!groups[group]) {
      groups[group] = [];
    }
    groups[group].push(session);
  });

  return groups;
}
