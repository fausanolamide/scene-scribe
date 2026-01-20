import { useState, useRef, useEffect, useCallback } from 'react';
import { Send, Bot, User, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
}

interface ChatAssistantProps {
  projectId?: string;
}

const quickPrompts = [
  "Analyze my script structure",
  "Create a shooting schedule",
  "List all props needed",
];

export function ChatAssistant({ projectId: initialProjectId }: ChatAssistantProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [localMessages, setLocalMessages] = useState<ChatMessage[]>([]);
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
      // Check if saved project still exists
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
  }, [selectedProjectId]);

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

  // Clear chat history mutation
  const clearHistoryMutation = useMutation({
    mutationFn: async () => {
      if (!inProjectContext) return;
      const { error } = await supabase
        .from('chat_messages')
        .delete()
        .eq('project_id', selectedProjectId);
      if (error) throw error;
    },
    onSuccess: () => {
      setLocalMessages([]);
      queryClient.invalidateQueries({ queryKey: ['chat-messages', selectedProjectId] });
      toast({ title: "Chat history cleared" });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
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
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-8"
              onClick={() => navigate('/asset-library')}
            >
              View Assets
            </Button>
            {messages.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-destructive hover:text-destructive"
                onClick={() => clearHistoryMutation.mutate()}
                disabled={clearHistoryMutation.isPending}
              >
                <Trash2 className="h-4 w-4 mr-1" />
                Clear History
              </Button>
            )}
          </div>
          </div>
        ) : (
          <p className="text-sm text-destructive pt-1">
            Select a project to chat and save AI outputs.
          </p>
        )}
      </CardHeader>



      <CardContent className="flex-1 flex flex-col p-0">
        <div className="flex-1 px-4" ref={scrollAreaRef}>
          <div className="space-y-4 pb-4">
            {messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 px-4">
                <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-6">
                  <Bot className="h-8 w-8 text-primary" />
                </div>
                <h3 className="text-lg font-medium mb-2">
                  {inProjectContext ? 'How can I help you today?' : 'Welcome to AI Assistant'}
                </h3>
                <p className="text-muted-foreground text-center max-w-md mb-8">
                  {inProjectContext
                    ? 'Ask me about script breakdowns, schedules, props, or any production planning.'
                    : 'Select a project above to start chatting and save your results.'}
                </p>
                {inProjectContext && (
                  <div className="flex flex-col gap-2 w-full max-w-sm">
                    <p className="text-sm text-muted-foreground text-center mb-2">Try one of these:</p>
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
                )}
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
        </div>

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