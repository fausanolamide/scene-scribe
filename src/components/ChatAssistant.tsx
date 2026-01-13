import { useState, useRef, useEffect, useCallback } from 'react';
import { Send, Bot, User, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

interface ChatMessage {
  id: string;
  message: string;
  is_ai_response: boolean;
  created_at: string;
  user_id: string;
}

interface ChatAssistantProps {
  projectId?: string;
  quickCommands?: string[];
}

export function ChatAssistant({ projectId: initialProjectId, quickCommands = [] }: ChatAssistantProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [localMessages, setLocalMessages] = useState<ChatMessage[]>([]);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const [selectedProjectId, setSelectedProjectId] = useState(initialProjectId || '');

  const isValidUUID = (id?: string) =>
    !!id && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id);
  const inProjectContext = isValidUUID(selectedProjectId);
  const selectedProject = useRef<{ id: string; name: string } | null>(null);

  // Fetch user's projects for selection
  const { data: projects = [], isLoading: projectsLoading } = useQuery({
    queryKey: ['projects', user?.id],
    queryFn: async () => {
      if (!user) return [];
      const { data, error } = await supabase
        .from('projects')
        .select('id, name')
        .order('updated_at', { ascending: false });
      if (error) throw error;
      return data as { id: string; name: string }[];
    },
    enabled: !!user,
  });

  // Auto-select first project if none chosen
  useEffect(() => {
    if (!selectedProjectId && projects.length > 0) {
      setSelectedProjectId(projects[0].id);
    }
  }, [projects, selectedProjectId]);

  useEffect(() => {
    const match = projects.find((p) => p.id === selectedProjectId) || null;
    selectedProject.current = match;
  }, [projects, selectedProjectId]);

  // Reset local messages when switching context
  useEffect(() => {
    if (!inProjectContext) {
      setLocalMessages([]);
    }
  }, [selectedProjectId, inProjectContext]);

  // Fetch chat messages only in project context
  const { data: dbMessages = [] } = useQuery({
    queryKey: ['chat-messages', selectedProjectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('project_id', selectedProjectId!)
        .order('created_at', { ascending: true });
      
      if (error) throw error;
      return data as ChatMessage[];
    },
    enabled: inProjectContext,
  });

  // Combine persisted messages (if any) with local optimistic ones
  const messages = inProjectContext ? [...dbMessages, ...localMessages] : localMessages;

  // Send message mutation with robust error handling
  const sendMessageMutation = useMutation({
    mutationFn: async (userMessage: string) => {
      try {
        const authToken = (await supabase.auth.getSession()).data.session?.access_token;
        const { data, error } = await supabase.functions.invoke('ai-assistant', {
          body: { 
            projectId: inProjectContext ? selectedProjectId : undefined, 
            message: userMessage 
          },
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined
        });

        if (error || !data) {
          console.error('ai-assistant failed:', error);
          throw new Error(error?.message || 'Failed to reach AI assistant edge function');
        }

        return data;
      } catch (error) {
        console.error('Chat error:', error);
        throw error;
      }
    },
    onSuccess: () => {
      if (inProjectContext) {
        queryClient.invalidateQueries({ queryKey: ['chat-messages', selectedProjectId] });
      }
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const runQuickCommand = useCallback(async (command: string) => {
    if (isLoading) return;
    if (!inProjectContext) {
      toast({
        title: "Select a project",
        description: "Pick a project to send AI requests and save outputs.",
        variant: "destructive",
      });
      return;
    }

    const tempUser: ChatMessage = {
      id: crypto.randomUUID(),
      message: command,
      is_ai_response: false,
      created_at: new Date().toISOString(),
      user_id: user?.id || 'local',
    };
    const tempBot: ChatMessage = {
      id: crypto.randomUUID(),
      message: '…',
      is_ai_response: true,
      created_at: new Date().toISOString(),
      user_id: 'ai',
    };
    setLocalMessages((prev) => [...prev, tempUser, tempBot]);

    try {
      setIsLoading(true);
      const aiResp = await sendMessageMutation.mutateAsync(command);
      setLocalMessages((prev) => {
        const filtered = prev.filter((m) => m.id !== tempBot.id && m.id !== tempUser.id);
        return [
          ...filtered,
          tempUser,
          {
            ...tempBot,
            message: aiResp?.response || aiResp?.data || 'No response received',
          },
        ];
      });
    } finally {
      setIsLoading(false);
    }
  }, [inProjectContext, isLoading, sendMessageMutation, toast, user?.id]);

  // Listen for quick-command events dispatched from other UI (e.g., Quick Commands card)
  useEffect(() => {
    const handler = (event: Event) => {
      const custom = event as CustomEvent<string>;
      if (typeof custom.detail === 'string') {
        runQuickCommand(custom.detail);
      }
    };
    window.addEventListener('ai-quick-command', handler as EventListener);
    return () => window.removeEventListener('ai-quick-command', handler as EventListener);
  }, [runQuickCommand]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim() || isLoading) return;
    if (!inProjectContext) {
      toast({
        title: "Select a project",
        description: "Pick a project to send AI requests and save outputs.",
        variant: "destructive",
      });
      return;
    }

    const userMessage = message.trim();
    const tempUser: ChatMessage = {
      id: crypto.randomUUID(),
      message: userMessage,
      is_ai_response: false,
      created_at: new Date().toISOString(),
      user_id: user?.id || 'local',
    };
    const tempBot: ChatMessage = {
      id: crypto.randomUUID(),
      message: '…',
      is_ai_response: true,
      created_at: new Date().toISOString(),
      user_id: 'ai',
    };

    setMessage('');
    setLocalMessages((prev) => [...prev, tempUser, tempBot]);
    setIsLoading(true);

    try {
      const aiResp = await sendMessageMutation.mutateAsync(userMessage);
      setLocalMessages((prev) => {
        const filtered = prev.filter((m) => m.id !== tempBot.id && m.id !== tempUser.id);
        return [
          ...filtered,
          tempUser,
          {
            ...tempBot,
            message: aiResp?.response || aiResp?.data || 'No response received',
          },
        ];
      });
    } finally {
      setIsLoading(false);
    }
  };

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    if (scrollAreaRef.current) {
      const scrollElement = scrollAreaRef.current.querySelector('[data-radix-scroll-area-viewport]');
      if (scrollElement) {
        scrollElement.scrollTop = scrollElement.scrollHeight;
      }
    }
  }, [messages]);

  return (
    <Card className="h-full flex flex-col min-h-0">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Bot className="h-5 w-5 text-primary" />
            AI Assistant
          </CardTitle>
          <div className="w-72">
            <Select
              value={selectedProjectId}
              onValueChange={setSelectedProjectId}
              disabled={projectsLoading || projects.length === 0}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select a project (required)" />
              </SelectTrigger>
              <SelectContent>
                {projects.map((project) => (
                  <SelectItem key={project.id} value={project.id}>
                    {project.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {inProjectContext ? (
          <div className="flex items-center justify-between text-sm text-muted-foreground pt-1">
            <span>
              Context: {selectedProject.current?.name || 'Project'} — all prompts and saves stay in this project.
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="h-8"
              onClick={() => {
                if (selectedProjectId) {
                  window.open(`/project/${selectedProjectId}`, '_blank');
                }
              }}
            >
              View project assets
            </Button>
          </div>
        ) : (
          <p className="text-sm text-destructive pt-1">
            Select a project to chat and save AI outputs.
          </p>
        )}
      </CardHeader>

      {quickCommands.length > 0 && (
        <div className="px-4 pb-2 flex flex-wrap gap-2">
          {quickCommands.map((cmd) => (
            <Button
              key={cmd}
              variant="secondary"
              size="sm"
              onClick={() => runQuickCommand(cmd)}
              disabled={!inProjectContext || isLoading}
              className="justify-start"
            >
              {cmd}
            </Button>
          ))}
        </div>
      )}

      <CardContent className="flex-1 flex flex-col p-0 min-h-0">
        <ScrollArea className="flex-1 px-4" ref={scrollAreaRef}>
          <div className="space-y-4 pb-4">
            {messages.length === 0 ? (
              <div className="text-center py-6 text-muted-foreground">
                <Bot className="h-8 w-8 mx-auto mb-3 opacity-50" />
                <p className="text-sm mb-4">
                  {inProjectContext
                    ? 'Your Nollywood AI Assistant for complete pre-production support!'
                    : 'Select a project to enable AI assistance and asset saving.'}
                </p>
                <div className="bg-muted/50 p-3 rounded-lg text-xs space-y-2 text-left">
                  <div><strong>🎬 Script Analysis:</strong> Scene breakdown, character analysis, dialogue review</div>
                  <div><strong>📋 Props & Costumes:</strong> Detailed prop lists, costume requirements, makeup notes</div>
                  <div><strong>📍 Locations:</strong> Scene locations, set requirements, logistics planning</div>
                  <div><strong>📅 Scheduling:</strong> Shooting schedules, call sheets, timeline optimization</div>
                  <div><strong>👥 Cast Management:</strong> Character casting, extras coordination, talent scheduling</div>
                  <div><strong>💰 Budget Planning:</strong> Cost breakdowns, resource allocation, vendor recommendations</div>
                  <div><strong>🎞️ Post-Production:</strong> Editing workflows, VFX planning, audio requirements</div>
                </div>
                <div className="mt-4 text-xs space-y-1">
                  <p className="font-medium">Try asking:</p>
                  <p>"Generate a shooting schedule for all market scenes"</p>
                  <p>"List all props needed for Scene 5"</p>
                  <p>"What are the costume requirements for the main characters?"</p>
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${
                    msg.is_ai_response ? 'justify-start' : 'justify-end'
                  }`}
                >
                  {msg.is_ai_response && (
                    <Bot className="h-6 w-6 text-primary shrink-0 mt-1" />
                  )}
                  <div
                    className={`max-w-[80%] rounded-lg p-3 text-sm ${
                      msg.is_ai_response
                        ? 'bg-muted text-foreground'
                        : 'bg-primary text-primary-foreground'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.message}</p>
                  </div>
                  {!msg.is_ai_response && (
                    <User className="h-6 w-6 text-muted-foreground shrink-0 mt-1" />
                  )}
                </div>
              ))
            )}
            {isLoading && (
              <div className="flex gap-3 justify-start">
                <Bot className="h-6 w-6 text-primary shrink-0 mt-1" />
                <div className="bg-muted rounded-lg p-3">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
              </div>
            )}
          </div>
        </ScrollArea>

        <div className="border-t p-4">
          <form onSubmit={handleSendMessage} className="flex gap-2">
            <Input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Ask about script breakdown, scheduling..."
              disabled={isLoading || !inProjectContext}
              className="flex-1"
            />
            <Button 
              type="submit" 
              size="icon"
              disabled={isLoading || !message.trim() || !inProjectContext}
            >
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </div>
      </CardContent>
    </Card>
  );
}