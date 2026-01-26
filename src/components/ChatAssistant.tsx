import { useState, useRef, useEffect, useCallback } from 'react';
import { Send, Bot, User, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useNavigate } from 'react-router-dom';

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
  session_id?: string;
}

interface ChatAssistantProps {
  projectId?: string;
  sessionId?: string | null;
  onSessionCreated?: (sessionId: string) => void;
}

const quickPrompts = [
  "Analyze my script structure",
  "Create a shooting schedule",
  "List all props needed",
  "Help me brainstorm ideas",
];

export function ChatAssistant({ 
  projectId: initialProjectId,
  sessionId: initialSessionId,
  onSessionCreated,
}: ChatAssistantProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [localMessages, setLocalMessages] = useState<ChatMessage[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(initialSessionId ?? null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  
  // Initialize from prop, then localStorage, then empty
  const [selectedProjectId, setSelectedProjectId] = useState(() => {
    if (initialProjectId) return initialProjectId;
    return localStorage.getItem('chat-assistant-project-id') || '';
  });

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

  // Persist selected project to localStorage
  useEffect(() => {
    if (selectedProjectId) {
      localStorage.setItem('chat-assistant-project-id', selectedProjectId);
    }
  }, [selectedProjectId]);

  // Auto-select first project only if none saved and none provided
  useEffect(() => {
    if (!selectedProjectId && projects.length > 0) {
      const savedId = localStorage.getItem('chat-assistant-project-id');
      const savedExists = savedId && projects.some(p => p.id === savedId);
      
      if (savedExists) {
        setSelectedProjectId(savedId!);
      } else {
        setSelectedProjectId(projects[0].id);
      }
    }
  }, [projects, selectedProjectId]);

  useEffect(() => {
    const match = projects.find((p) => p.id === selectedProjectId) || null;
    selectedProject.current = match;
  }, [projects, selectedProjectId]);

  // Reset local messages when switching context
  useEffect(() => {
    setLocalMessages([]);
    setCurrentSessionId(initialSessionId ?? null);
  }, [selectedProjectId, initialSessionId]);

  // Fetch chat messages by session ID
  const { data: dbMessages = [] } = useQuery({
    queryKey: ['chat-messages', currentSessionId],
    queryFn: async () => {
      if (!currentSessionId) return [];
      const { data, error } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('session_id', currentSessionId)
        .order('created_at', { ascending: true });
      
      if (error) throw error;
      return data as ChatMessage[];
    },
    enabled: !!currentSessionId,
  });

  // Combine persisted messages (if any) with local optimistic ones
  const messages = currentSessionId ? [...dbMessages, ...localMessages] : localMessages;

  // Create a new session
  const createSession = async (firstMessage: string): Promise<string> => {
    const title = firstMessage.length > 50 
      ? firstMessage.substring(0, 47) + '...' 
      : firstMessage;

    const { data, error } = await supabase
      .from('chat_sessions')
      .insert({
        user_id: user!.id,
        project_id: inProjectContext ? selectedProjectId : null,
        title,
      })
      .select()
      .single();

    if (error) throw error;
    return data.id;
  };

  // Send message mutation with robust error handling
  const sendMessageMutation = useMutation({
    mutationFn: async ({ userMessage, sessionId }: { userMessage: string; sessionId: string }) => {
      try {
        const authToken = (await supabase.auth.getSession()).data.session?.access_token;
        const { data, error } = await supabase.functions.invoke('ai-assistant', {
          body: { 
            projectId: inProjectContext ? selectedProjectId : undefined, 
            message: userMessage,
            sessionId,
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
      if (currentSessionId) {
        queryClient.invalidateQueries({ queryKey: ['chat-messages', currentSessionId] });
        queryClient.invalidateQueries({ queryKey: ['chat-sessions'] });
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

  // Clear chat history mutation
  const clearHistoryMutation = useMutation({
    mutationFn: async () => {
      if (!currentSessionId) return;
      const { error } = await supabase
        .from('chat_messages')
        .delete()
        .eq('session_id', currentSessionId);
      if (error) throw error;
    },
    onSuccess: () => {
      setLocalMessages([]);
      queryClient.invalidateQueries({ queryKey: ['chat-messages', currentSessionId] });
      toast({ title: "Chat history cleared" });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const runQuickCommand = useCallback(async (command: string) => {
    if (isLoading) return;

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
      
      // Create session if needed
      let sessionId = currentSessionId;
      if (!sessionId) {
        sessionId = await createSession(command);
        setCurrentSessionId(sessionId);
        onSessionCreated?.(sessionId);
      }

      const aiResp = await sendMessageMutation.mutateAsync({ userMessage: command, sessionId });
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
  }, [currentSessionId, isLoading, sendMessageMutation, user?.id, onSessionCreated]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim() || isLoading) return;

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
      // Create session if needed
      let sessionId = currentSessionId;
      if (!sessionId) {
        sessionId = await createSession(userMessage);
        setCurrentSessionId(sessionId);
        onSessionCreated?.(sessionId);
      }

      const aiResp = await sendMessageMutation.mutateAsync({ userMessage, sessionId });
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
      scrollAreaRef.current.scrollTop = scrollAreaRef.current.scrollHeight;
    }
  }, [messages]);

  return (
    <div className="h-full flex flex-col">
      {/* Header with project selector */}
      <div className="px-4 py-3 border-b flex items-center justify-between gap-3 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span>Project context:</span>
          <Select
            value={selectedProjectId}
            onValueChange={setSelectedProjectId}
            disabled={projectsLoading || projects.length === 0}
          >
            <SelectTrigger className="w-48 h-8">
              <SelectValue placeholder="Select a project" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="global">No project (general)</SelectItem>
              {projects.map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  {project.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2">
          {messages.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-destructive hover:text-destructive"
              onClick={() => clearHistoryMutation.mutate()}
              disabled={clearHistoryMutation.isPending}
            >
              <Trash2 className="h-4 w-4 mr-1" />
              Clear
            </Button>
          )}
        </div>
      </div>

      {/* Messages Area */}
      <div 
        ref={scrollAreaRef}
        className="flex-1 overflow-y-auto px-4 py-4"
      >
        <div className="max-w-3xl mx-auto space-y-4">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 px-4">
              <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-6">
                <Bot className="h-8 w-8 text-primary" />
              </div>
              <h3 className="text-xl font-medium mb-2">
                How can I help you today?
              </h3>
              <p className="text-muted-foreground text-center max-w-md mb-8">
                Ask me about script breakdowns, schedules, props, or any production planning.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-lg">
                {quickPrompts.map((prompt) => (
                  <Button
                    key={prompt}
                    variant="outline"
                    size="sm"
                    className="justify-start h-auto py-3 px-4 text-left"
                    onClick={() => runQuickCommand(prompt)}
                    disabled={isLoading}
                  >
                    <span className="truncate">{prompt}</span>
                  </Button>
                ))}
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
                  <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                    <Bot className="h-4 w-4 text-primary" />
                  </div>
                )}
                <div
                  className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm ${
                    msg.is_ai_response
                      ? 'bg-muted text-foreground'
                      : 'bg-primary text-primary-foreground'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.message}</p>
                </div>
                {!msg.is_ai_response && (
                  <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center shrink-0">
                    <User className="h-4 w-4 text-primary-foreground" />
                  </div>
                )}
              </div>
            ))
          )}
          {isLoading && (
            <div className="flex gap-3 justify-start">
              <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                <Bot className="h-4 w-4 text-primary" />
              </div>
              <div className="bg-muted rounded-2xl px-4 py-3">
                <Loader2 className="h-4 w-4 animate-spin" />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Input Area */}
      <div className="border-t p-4 bg-background">
        <form onSubmit={handleSendMessage} className="max-w-3xl mx-auto">
          <div className="flex gap-2">
            <Input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Ask about script breakdown, scheduling..."
              disabled={isLoading}
              className="flex-1"
            />
            <Button 
              type="submit" 
              size="icon"
              disabled={isLoading || !message.trim()}
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}