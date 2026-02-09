import { useState, useEffect } from 'react';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Progress } from '@/components/ui/progress';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { 
  FileText, Loader2, Film, Users, Wrench, 
  MapPin, Download, Languages,
  Shirt, Sparkles, Clapperboard, ChevronDown, Eye
} from 'lucide-react';
import { toast } from 'sonner';
import { useJobStatus } from '@/hooks/useJobStatus';
import { extractTextFromFile } from '@/lib/extractText';

// Keep in sync with `supabase/functions/script-breakdown-pro/index.ts`
const MAX_SCRIPT_CHARS = 20_000;

interface Translation {
  id: string;
  language: string;
  translated_text: string;
  file_path: string | null;
  created_at: string;
}

interface ComprehensiveBreakdown {
  scenes: any[];
  characters: { name: string; type: string; scene_count: number; scenes: number[] }[];
  props: { name: string; scenes: number[]; quantity?: number }[];
  locations: { name: string; int_ext: string; time: string[]; scenes: number[] }[];
  wardrobe: { character: string; items: string[]; changes: number }[];
  vfx_requirements: { type: string; complexity: string; scenes: number[] }[];
  production_requirements: {
    stunts: string[];
    animals: string[];
    children: number;
    vehicles: string[];
    crowd_scenes: number[];
    special_equipment: string[];
  };
  statistics: {
    total_scenes: number;
    total_pages: number;
    total_characters: number;
    total_locations: number;
    total_locations: number;
    shooting_days_estimate: number;
  };
  script_type?: 'animation' | 'live_action';
}

function ScriptBreakdownContent() {
  const { user } = useAuth();
  const [scriptText, setScriptText] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentJobId, setCurrentJobId] = useState<string | null>(null);
  const [breakdowns, setBreakdowns] = useState<any[]>([]);
  const [selectedBreakdown, setSelectedBreakdown] = useState<ComprehensiveBreakdown | null>(null);
  const [selectedBreakdownId, setSelectedBreakdownId] = useState<string | null>(null);
  const [translationLangs, setTranslationLangs] = useState<string[]>([]);
  const [processingStep, setProcessingStep] = useState('');
  const [progress, setProgress] = useState(0);
  const [translations, setTranslations] = useState<Translation[]>([]);
  const [isTranslating, setIsTranslating] = useState(false);
  const [showTranslateDialog, setShowTranslateDialog] = useState(false);
  const [postTranslateLangs, setPostTranslateLangs] = useState<string[]>([]);
  const [expandedTranslation, setExpandedTranslation] = useState<string | null>(null);
  
  // New UX states
  const [activeTab, setActiveTab] = useState('upload');
  const [translatedScripts, setTranslatedScripts] = useState<Record<string, string>>({});
  const [selectedTranslateLanguage, setSelectedTranslateLanguage] = useState('');
  const [movieName, setMovieName] = useState('');
  const [showPdfDialog, setShowPdfDialog] = useState(false);
  
  const { job, isPolling } = useJobStatus(currentJobId);
  
  const africanLanguages = [
    { code: 'yoruba', name: 'Yoruba' },
    { code: 'igbo', name: 'Igbo' },
    { code: 'hausa', name: 'Hausa' },
    { code: 'swahili', name: 'Swahili' },
    { code: 'amharic', name: 'Amharic' },
    { code: 'french', name: 'French' },
    { code: 'portuguese', name: 'Portuguese' },
    { code: 'arabic', name: 'Arabic' },
  ];

  useEffect(() => {
    if (user) {
      loadBreakdowns();
    }
  }, [user]);

  useEffect(() => {
    if (selectedBreakdownId) {
      loadTranslations(selectedBreakdownId);
    }
  }, [selectedBreakdownId]);

  useEffect(() => {
      if (selectedBreakdown) {
          console.log('Selected Breakdown Data:', selectedBreakdown);
          console.log('Wardrobe Data:', selectedBreakdown.wardrobe);
      }
  }, [selectedBreakdown]);

  useEffect(() => {
    if (job) {
      if (job.status === 'processing') {
        setProcessingStep('Analyzing script...');
        setProgress(50);
      } else if (job.status === 'done') {
        setIsProcessing(false);
        setCurrentJobId(null);
        setProgress(100);
        toast.success('Script breakdown completed!');
        
        // Clear the script text and translation selections
        setScriptText('');
        setTranslationLangs([]);
        setTranslatedScripts({});
        
        // Load breakdowns (force select newest) and navigate to results
        loadBreakdowns(true).then(() => {
          setActiveTab('results');
        });
      } else if (job.status === 'failed') {
        setIsProcessing(false);
        setCurrentJobId(null);
        setProgress(0);
        toast.error(`Breakdown failed: ${job.error_message || 'Unknown error'}`);
      }
    }
  }, [job]);

  const loadTranslations = async (breakdownId: string) => {
    try {
      const { data, error } = await supabase
        .from('translations')
        .select('*')
        .eq('breakdown_id', breakdownId)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setTranslations(data || []);
    } catch (error: any) {
      console.error('Failed to load translations:', error);
    }
  };

  const loadBreakdowns = async (forceSelectNewest = false) => {
    try {
      const { data, error } = await supabase
        .from('breakdowns')
        .select('*')
        .eq('type', 'comprehensive')
        .order('created_at', { ascending: false });

      if (error) throw error;
      
      setBreakdowns(data || []);
      
      // Always select the first (newest) breakdown if forceSelectNewest is true,
      // or if no breakdown is currently selected
      if (data && data.length > 0 && (forceSelectNewest || !selectedBreakdown)) {
        setSelectedBreakdown(data[0].breakdown as unknown as ComprehensiveBreakdown);
        setSelectedBreakdownId(data[0].id);
      }
    } catch (error: any) {
      console.error('Failed to load breakdowns:', error);
      toast.error('Failed to load breakdowns');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    toast.loading('Loading script...', { id: 'script-load' });

    try {
      const { text } = await extractTextFromFile(file);
      if (!text) {
        throw new Error('No readable text found in this file.');
      }

      if (text.length > MAX_SCRIPT_CHARS) {
        toast.error(
          `Script is too large (${text.length.toLocaleString()} chars). Please trim to under ${MAX_SCRIPT_CHARS.toLocaleString()} characters (roughly ~100 pages) before generating.`
        );
        setScriptText(text.slice(0, MAX_SCRIPT_CHARS));
      } else {
        setScriptText(text);
      }

      toast.success('Script loaded successfully', { id: 'script-load' });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to load script';
      toast.error(message, { id: 'script-load' });
    } finally {
      // Allow re-uploading the same file
      e.target.value = '';
    }
  };

  const generateBreakdown = async () => {
    if (!scriptText.trim()) {
      toast.error('Please enter or upload script text');
      return;
    }

    if (scriptText.length < 100) {
      toast.error('Script is too short. Minimum 100 characters required.');
      return;
    }

    if (scriptText.length > MAX_SCRIPT_CHARS) {
      toast.error(
        `Script is too large (${scriptText.length.toLocaleString()} chars). Limit is ${MAX_SCRIPT_CHARS.toLocaleString()} characters. Please split the script into smaller parts.`
      );
      return;
    }

    setIsProcessing(true);
    setProgress(10);
    setProcessingStep('Creating job...');

    try {
      // Create job first
      const { data: newJob, error: jobError } = await supabase
        .from('jobs')
        .insert({
          user_id: user?.id,
          type: 'script-breakdown',
          status: 'pending',
          input_data: { scriptLength: scriptText.length }
        })
        .select()
        .single();

      if (jobError) throw jobError;

      setCurrentJobId(newJob.id);
      setProgress(20);
      setProcessingStep('Uploading...');

      // Call the pro breakdown function
      const { error } = await supabase.functions.invoke('script-breakdown-pro', {
        body: {
          scriptText,
          jobId: newJob.id,
          projectId: null,
          translateTo: translationLangs
        }
      });

      if (error) throw error;

      setProgress(30);
      setProcessingStep('Processing in background...');
      toast.info('Script breakdown started! Processing in background...');
      
    } catch (error: any) {
      console.error('Breakdown generation error:', error);
      toast.error(`Failed to start breakdown: ${error.message}`);
      setIsProcessing(false);
      setCurrentJobId(null);
      setProgress(0);
    }
  };

  const exportToCSV = () => {
    if (!selectedBreakdown) return;

    let csv = 'Scene,Slugline,INT/EXT,Time,Location,Characters,Props,Wardrobe,VFX,Pages\n';
    selectedBreakdown.scenes?.forEach(scene => {
      csv += `${scene.scene_number},"${scene.slugline || ''}",${scene.int_ext || ''},${scene.time || ''},"${scene.location || ''}","${(scene.characters || []).join('; ')}","${(scene.props || []).join('; ')}","${(scene.wardrobe || []).join('; ')}","${(scene.vfx_sfx || []).join('; ')}",${scene.estimated_pages || 0}\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `breakdown_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Breakdown exported to CSV');
  };

  const exportToPDF = (movieName: string = 'Untitled Project') => {
    if (!selectedBreakdown) return;

    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 15;
    const contentWidth = pageWidth - margin * 2;
    const currentDate = new Date().toLocaleDateString('en-US', { 
      year: 'numeric', month: 'long', day: 'numeric' 
    });
    let yPos = margin;
    let pageNumber = 1;

    // Helper: Add page header
    const addPageHeader = () => {
      doc.setFontSize(8);
      doc.setTextColor(120);
      doc.text(`${movieName} - Script Breakdown`, margin, 10);
      doc.text(currentDate, pageWidth - margin - 30, 10);
    };

    // Helper: Add page footer
    const addPageFooter = () => {
      doc.setFontSize(8);
      doc.setTextColor(120);
      doc.text('Generated by Nolly AI', margin, pageHeight - 8);
      doc.text(`Page ${pageNumber}`, pageWidth - margin - 10, pageHeight - 8);
    };

    // Helper: Check if we need new page
    const checkNewPage = (neededHeight: number) => {
      if (yPos + neededHeight > pageHeight - 20) {
        addPageFooter();
        doc.addPage();
        pageNumber++;
        addPageHeader();
        yPos = 20;
      }
    };

    // Helper: Draw table
    const drawTable = (headers: string[], rows: string[][], colWidths: number[]) => {
      const rowHeight = 8;
      const headerHeight = 10;
      
      checkNewPage(headerHeight + rowHeight * Math.min(rows.length, 5));
      
      // Header
      doc.setFillColor(41, 37, 36); // Dark brown/black
      doc.rect(margin, yPos, contentWidth, headerHeight, 'F');
      doc.setTextColor(255);
      doc.setFontSize(9);
      doc.setFont('helvetica', 'bold');
      
      let xPos = margin + 3;
      headers.forEach((header, i) => {
        doc.text(header, xPos, yPos + 7);
        xPos += colWidths[i];
      });
      yPos += headerHeight;
      
      // Rows
      doc.setTextColor(0);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      
      rows.forEach((row, rowIdx) => {
        checkNewPage(rowHeight);
        
        // Alternate row colors
        if (rowIdx % 2 === 0) {
          doc.setFillColor(245, 245, 245);
          doc.rect(margin, yPos, contentWidth, rowHeight, 'F');
        }
        
        xPos = margin + 3;
        row.forEach((cell, i) => {
          const truncated = cell.length > 35 ? cell.substring(0, 32) + '...' : cell;
          doc.text(truncated, xPos, yPos + 6);
          xPos += colWidths[i];
        });
        yPos += rowHeight;
      });
      
      yPos += 5;
    };

    // Helper: Section title (starts on new page)
    const addSectionTitle = (title: string) => {
      // Start new page for each section
      addPageFooter();
      doc.addPage();
      pageNumber++;
      addPageHeader();
      yPos = 25;
      
      doc.setFontSize(18);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(41, 37, 36);
      doc.text(title, margin, yPos);
      yPos += 10;
      doc.setDrawColor(200);
      doc.line(margin, yPos, pageWidth - margin, yPos);
      yPos += 10;
    };

    // ========== PAGE 1: COVER & OVERVIEW ==========
    addPageHeader();
    
    // Title Section
    doc.setFontSize(28);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(41, 37, 36);
    doc.text(movieName, margin, 45);
    
    doc.setFontSize(16);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100);
    doc.text('Script Breakdown Report', margin, 55);
    
    doc.setFontSize(10);
    doc.text(`Generated: ${currentDate}`, margin, 65);
    doc.text('Powered by Nolly AI', margin, 72);
    
    yPos = 90;
    
    // Statistics Overview Box
    doc.setFillColor(249, 250, 251);
    doc.roundedRect(margin, yPos, contentWidth, 50, 3, 3, 'F');
    doc.setDrawColor(229, 231, 235);
    doc.roundedRect(margin, yPos, contentWidth, 50, 3, 3, 'S');
    
    const stats = selectedBreakdown.statistics || {};
    const statItems = [
      { label: 'Total Scenes', value: String(stats.total_scenes || 0) },
      { label: 'Est. Pages', value: (stats.total_pages || 0).toFixed(1) },
      { label: 'Characters', value: String(stats.total_characters || 0) },
      { label: 'Locations', value: String(stats.total_locations || 0) },
      { label: 'Shooting Days', value: String(stats.shooting_days_estimate || 0) },
    ];
    
    const statWidth = contentWidth / statItems.length;
    doc.setFontSize(20);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(41, 37, 36);
    
    statItems.forEach((stat, i) => {
      const x = margin + statWidth * i + statWidth / 2;
      doc.text(stat.value, x, yPos + 22, { align: 'center' });
      doc.setFontSize(9);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(100);
      doc.text(stat.label, x, yPos + 35, { align: 'center' });
      doc.setFontSize(20);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(41, 37, 36);
    });
    
    yPos = 155;
    
    // ========== CHARACTERS TABLE ==========
    addSectionTitle('Characters');
    if (selectedBreakdown.characters?.length > 0) {
      const charHeaders = ['Character Name', 'Type', 'Scenes'];
      const charRows = selectedBreakdown.characters.map(char => [
        char.name || '',
        char.type || 'supporting',
        String(char.scene_count || 0)
      ]);
      drawTable(charHeaders, charRows, [80, 60, 40]);
    } else {
      doc.setFontSize(10);
      doc.setTextColor(100);
      doc.text('No characters identified', margin, yPos);
      yPos += 10;
    }
    
    // ========== LOCATIONS TABLE ==========
    addSectionTitle('Locations');
    if (selectedBreakdown.locations?.length > 0) {
      const locHeaders = ['Location', 'INT/EXT', 'Scenes'];
      const locRows = selectedBreakdown.locations.map(loc => [
        loc.name || '',
        loc.int_ext || 'N/A',
        String((loc.scenes || []).length)
      ]);
      drawTable(locHeaders, locRows, [90, 50, 40]);
    } else {
      doc.setFontSize(10);
      doc.setTextColor(100);
      doc.text('No locations identified', margin, yPos);
      yPos += 10;
    }
    
    // ========== PROPS ==========
    if ((selectedBreakdown.props || []).length > 0) {
      addSectionTitle('Props');
      const propsHeaders = ['Prop Name', 'Scenes Used'];
      const propsRows = (selectedBreakdown.props || []).map(prop => [
        prop.name || '',
        (prop.scenes || []).join(', ') || 'N/A'
      ]);
      drawTable(propsHeaders, propsRows, [100, 80]);
    }
    
    // ========== VFX REQUIREMENTS ==========
    if ((selectedBreakdown.vfx_requirements || []).length > 0) {
      addSectionTitle('VFX Requirements');
      const vfxHeaders = ['Effect Type', 'Complexity', 'Scenes'];
      const vfxRows = (selectedBreakdown.vfx_requirements || []).map(vfx => [
        vfx.type || '',
        vfx.complexity || 'medium',
        (vfx.scenes || []).join(', ') || 'N/A'
      ]);
      drawTable(vfxHeaders, vfxRows, [80, 50, 50]);
    }
    
    // ========== PRODUCTION REQUIREMENTS ==========
    const prodReqs = selectedBreakdown.production_requirements;
    if (prodReqs) {
      const hasAnyReqs = (prodReqs.stunts?.length || 0) > 0 ||
                         (prodReqs.vehicles?.length || 0) > 0 ||
                         (prodReqs.animals?.length || 0) > 0 ||
                         (prodReqs.children || 0) > 0 ||
                         (prodReqs.special_equipment?.length || 0) > 0;
      
      if (hasAnyReqs) {
        addSectionTitle('Production Requirements');
        const reqItems: string[][] = [];
        
        if ((prodReqs.stunts?.length || 0) > 0) {
          reqItems.push(['Stunts', (prodReqs.stunts || []).join(', ')]);
        }
        if ((prodReqs.vehicles?.length || 0) > 0) {
          reqItems.push(['Vehicles', (prodReqs.vehicles || []).join(', ')]);
        }
        if ((prodReqs.animals?.length || 0) > 0) {
          reqItems.push(['Animals', (prodReqs.animals || []).join(', ')]);
        }
        if ((prodReqs.children || 0) > 0) {
          reqItems.push(['Children Required', String(prodReqs.children)]);
        }
        if ((prodReqs.special_equipment?.length || 0) > 0) {
          reqItems.push(['Special Equipment', (prodReqs.special_equipment || []).join(', ')]);
        }
        
        drawTable(['Requirement', 'Details'], reqItems, [60, 120]);
      }
    }
    
    // Add final page footer
    addPageFooter();
    
    // Save
    const sanitizedName = movieName.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
    doc.save(`${sanitizedName}_breakdown_${Date.now()}.pdf`);
    toast.success('PDF exported successfully!');
  };

  const handleTranslateBreakdown = async () => {
    if (!selectedBreakdownId || postTranslateLangs.length === 0) {
      toast.error('Please select at least one language');
      return;
    }

    // Find the breakdown to get the raw text
    const breakdown = breakdowns.find(b => b.id === selectedBreakdownId);
    if (!breakdown?.raw_text) {
      toast.error('No script text available for translation');
      return;
    }

    if (typeof breakdown.raw_text === 'string' && breakdown.raw_text.length > MAX_SCRIPT_CHARS) {
      toast.error(
        `Script is too large (${breakdown.raw_text.length.toLocaleString()} chars). Translation limit is ${MAX_SCRIPT_CHARS.toLocaleString()} characters. Please split and translate in parts.`
      );
      return;
    }

    setIsTranslating(true);
    setShowTranslateDialog(false);

    try {
      const authToken = (await supabase.auth.getSession()).data.session?.access_token;
      
      if (!authToken) {
        throw new Error('Authentication required');
      }

      const { data, error } = await supabase.functions.invoke('breakdown-translate', {
        body: {
          scriptText: breakdown.raw_text,
          targetLangs: postTranslateLangs,
          projectId: breakdown.project_id || null
        },
        headers: {
          Authorization: `Bearer ${authToken}`
        }
      });

      if (error) throw error;

      toast.success(`Translated to ${postTranslateLangs.length} language(s)!`);
      setPostTranslateLangs([]);
      
      // Reload translations
      await loadTranslations(selectedBreakdownId);
      
    } catch (error: any) {
      console.error('Translation error:', error);
      toast.error(`Translation failed: ${error.message}`);
    } finally {
      setIsTranslating(false);
    }
  };

  const downloadTranslation = (translation: Translation) => {
    const blob = new Blob([translation.translated_text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `translation_${translation.language}_${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Translation downloaded!');
  };

  // Standalone script translation (on Upload tab)
  const handleTranslateScript = async () => {
    if (!scriptText.trim()) {
      toast.error('Please enter script text first');
      return;
    }

    if (!selectedTranslateLanguage) {
      toast.error('Please select a target language');
      return;
    }

    if (scriptText.length > MAX_SCRIPT_CHARS) {
      toast.error(
        `Script is too large (${scriptText.length.toLocaleString()} chars). Translation limit is ${MAX_SCRIPT_CHARS.toLocaleString()} characters. Please split and translate in parts.`
      );
      return;
    }

    setIsTranslating(true);

    try {
      const authToken = (await supabase.auth.getSession()).data.session?.access_token;
      
      if (!authToken) {
        throw new Error('Authentication required');
      }

      const { data, error } = await supabase.functions.invoke('breakdown-translate', {
        body: {
          scriptText: scriptText.trim(),
          targetLangs: [selectedTranslateLanguage],
          projectId: null
        },
        headers: {
          Authorization: `Bearer ${authToken}`
        }
      });

      if (error) throw error;

      // Get the translation for the selected language
      const translation = data.translations?.[selectedTranslateLanguage];
      if (translation) {
        // Store in local state for display
        setTranslatedScripts(prev => ({
          ...prev,
          [selectedTranslateLanguage]: translation
        }));
        
        const langName = africanLanguages.find(l => l.code === selectedTranslateLanguage)?.name || selectedTranslateLanguage;
        toast.success(`Translated to ${langName}!`);
      } else {
        throw new Error('No translation received');
      }
      
    } catch (error: any) {
      console.error('Translation error:', error);
      toast.error(`Translation failed: ${error.message}`);
    } finally {
      setIsTranslating(false);
    }
  };

  const downloadTranslatedScript = async (langCode: string, text: string, format: 'txt' | 'pdf' = 'txt') => {
    const langName = africanLanguages.find(l => l.code === langCode)?.name || langCode;
    const timestamp = new Date().toLocaleDateString();
    
    if (format === 'pdf') {
      try {
        // Create a temporary container for rendering
        const container = document.createElement('div');
        container.style.position = 'absolute';
        container.style.left = '-9999px';
        container.style.width = '210mm'; // A4 width
        container.style.padding = '20mm';
        container.style.backgroundColor = 'white';
        container.style.fontFamily = 'Arial, sans-serif';
        container.style.fontSize = '12pt';
        container.style.lineHeight = '1.6';
        container.style.color = 'black';
        
        // Add content with proper formatting
        container.innerHTML = `
          <div style="margin-bottom: 20px;">
            <h1 style="font-size: 24pt; margin: 0; font-weight: bold;">Translated Script</h1>
            <p style="font-size: 11pt; color: #666; margin: 5px 0 0 0;">Language: ${langName} • Generated: ${timestamp}</p>
            <hr style="border: none; border-top: 1px solid #ccc; margin: 15px 0;" />
          </div>
          <div style="white-space: pre-wrap; word-wrap: break-word;">${text
            .split(/\n\n+/)
            .map(para => {
              const trimmed = para.trim();
              if (!trimmed) return '';
              
              // Check if it's a heading or character name
              const isHeading = /^(FADE|INT\.|EXT\.|TITLE|À|NÍ|NÍ NÚ|TI|ṢÍṢẸ́|PÀDÉ)/i.test(trimmed);
              const isCharacterName = trimmed === trimmed.toUpperCase() && 
                                      trimmed.length < 50 && 
                                      !trimmed.includes('.');
              
              if (isHeading || isCharacterName) {
                return `<p style="margin: 15px 0 8px 0; font-weight: bold; font-size: 13pt;">${trimmed}</p>`;
              }
              return `<p style="margin: 8px 0;">${trimmed}</p>`;
            })
            .join('')}</div>
        `;
        
        document.body.appendChild(container);
        
        // Render to canvas
        const canvas = await html2canvas(container, {
          scale: 2,
          useCORS: true,
          logging: false,
          backgroundColor: '#ffffff'
        });
        
        document.body.removeChild(container);
        
        // Convert to PDF
        const imgData = canvas.toDataURL('image/png');
        const pdf = new jsPDF('p', 'mm', 'a4');
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = pdf.internal.pageSize.getHeight();
        const imgWidth = canvas.width;
        const imgHeight = canvas.height;
        const ratio = Math.min(pdfWidth / imgWidth, pdfHeight / imgHeight);
        const imgX = (pdfWidth - imgWidth * ratio) / 2;
        const imgY = 0;
        
        pdf.addImage(imgData, 'PNG', imgX, imgY, imgWidth * ratio, imgHeight * ratio);
        
        // Handle multiple pages if content is long
        let heightLeft = imgHeight * ratio - pdfHeight;
        let position = 0;
        
        while (heightLeft > 0) {
          position -= pdfHeight;
          pdf.addPage();
          pdf.addImage(imgData, 'PNG', imgX, position, imgWidth * ratio, imgHeight * ratio);
          heightLeft -= pdfHeight;
        }
        
        pdf.save(`script_${langName.toLowerCase()}_${Date.now()}.pdf`);
        toast.success('PDF downloaded with full Unicode support!');
      } catch (error) {
        console.error('PDF generation error:', error);
        toast.error('Failed to generate PDF. Try downloading as text instead.');
      }
    } else {
      const blob = new Blob([text], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `script_${langName.toLowerCase()}_${Date.now()}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Text file downloaded!');
    }
  };

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-2">
            <Film className="h-8 w-8" />
            Professional Script Breakdown
          </h1>
          <p className="text-muted-foreground mt-2">
            AI-powered comprehensive breakdown with production requirements
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="upload">Upload & Translate</TabsTrigger>
          <TabsTrigger value="results">Results & Export</TabsTrigger>
        </TabsList>

        <TabsContent value="upload" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Upload Script</CardTitle>
              <CardDescription>
                Upload a script file or paste text for comprehensive breakdown
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="script-file">Upload Script File (TXT, PDF, DOCX)</Label>
                <div className="flex gap-2 mt-2">
                  <Input
                    id="script-file"
                    type="file"
                    accept=".txt,.pdf,.doc,.docx"
                    onChange={handleFileUpload}
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="script-text">Or Paste Script Text</Label>
                <Textarea
                  id="script-text"
                  value={scriptText}
                  onChange={(e) => setScriptText(e.target.value)}
                  placeholder="Paste your script here..."
                  className="min-h-[300px] mt-2"
                />
                <p className="text-sm text-muted-foreground mt-1">
                  {scriptText.length} characters • ~{Math.ceil(scriptText.length / 1800)} pages
                </p>
                <p className="text-sm text-muted-foreground">
                  Limit: {MAX_SCRIPT_CHARS.toLocaleString()} characters. Split longer scripts into parts.
                </p>
              </div>

              {isProcessing && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">{processingStep}</span>
                    <span className="font-medium">{progress}%</span>
                  </div>
                  <Progress value={progress} className="w-full" />
                </div>
              )}

              <Button
                onClick={generateBreakdown}
                disabled={isProcessing || !scriptText.trim()}
                className="w-full"
                size="lg"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    <FileText className="h-4 w-4 mr-2" />
                    Generate Professional Breakdown
                  </>
                )}
              </Button>
              
              <p className="text-xs text-muted-foreground text-center">
                Cost: ~₦150 per 10-page script
              </p>
            </CardContent>
          </Card>

          {/* Translate Script Section */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Languages className="h-5 w-5" />
                Translate Script
              </CardTitle>
              <CardDescription>
                Translate your script to African languages before breakdown
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex gap-4 items-end">
                <div className="flex-1">
                  <Label>Target Language</Label>
                  <Select value={selectedTranslateLanguage} onValueChange={setSelectedTranslateLanguage}>
                    <SelectTrigger className="mt-1">
                      <SelectValue placeholder="Select language" />
                    </SelectTrigger>
                    <SelectContent>
                      {africanLanguages.map(lang => (
                        <SelectItem key={lang.code} value={lang.code}>
                          {lang.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button 
                  onClick={handleTranslateScript}
                  disabled={isTranslating || !scriptText.trim() || !selectedTranslateLanguage}
                >
                  {isTranslating ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Translating...
                    </>
                  ) : (
                    <>
                      <Languages className="h-4 w-4 mr-2" />
                      Translate
                    </>
                  )}
                </Button>
              </div>

              {Object.keys(translatedScripts).length > 0 && (
                <div className="space-y-3 pt-4 border-t">
                  <Label>Translations</Label>
                  {Object.entries(translatedScripts).map(([langCode, text]) => (
                    <Collapsible key={langCode}>
                      <div className="flex items-center justify-between p-3 border rounded-lg bg-muted/30">
                        <div className="flex items-center gap-3">
                          <Badge variant="secondary">
                            {africanLanguages.find(l => l.code === langCode)?.name || langCode}
                          </Badge>
                          <span className="text-sm text-muted-foreground">
                            {text.length.toLocaleString()} chars
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <CollapsibleTrigger asChild>
                            <Button variant="ghost" size="sm">
                              <Eye className="h-4 w-4 mr-1" />
                              View
                            </Button>
                          </CollapsibleTrigger>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="outline" size="sm">
                                <Download className="h-4 w-4 mr-1" />
                                <ChevronDown className="h-3 w-3" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => downloadTranslatedScript(langCode, text, 'txt')}>
                                <FileText className="h-4 w-4 mr-2" />
                                Download as TXT
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => downloadTranslatedScript(langCode, text, 'pdf')}>
                                <FileText className="h-4 w-4 mr-2" />
                                Download as PDF
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                      <CollapsibleContent>
                        <div className="mt-2 p-3 bg-muted rounded-lg max-h-60 overflow-y-auto">
                          <pre className="text-sm whitespace-pre-wrap font-sans">
                            {text}
                          </pre>
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  ))}
                </div>
              )}

              <p className="text-xs text-muted-foreground">
                Cost: 5 credits per translation
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="results" className="space-y-4">
          {!selectedBreakdown ? (
            <Card>
              <CardContent className="py-12 text-center">
                <FileText className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                <p className="text-muted-foreground">No breakdowns available yet</p>
                <p className="text-sm text-muted-foreground mt-2">
                  Upload a script to generate your first breakdown
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-semibold flex items-center gap-2">
                    Comprehensive Breakdown
                    {selectedBreakdown.script_type === 'animation' && (
                        <Badge variant="secondary" className="bg-purple-100 text-purple-800 hover:bg-purple-100">
                            Animation
                        </Badge>
                    )}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {selectedBreakdown.statistics?.total_scenes || 0} scenes • {(selectedBreakdown.statistics?.total_pages || 0).toFixed(1)} pages
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={exportToCSV}>
                    <Download className="h-4 w-4 mr-2" />
                    CSV
                  </Button>
                  <Dialog open={showPdfDialog} onOpenChange={setShowPdfDialog}>
                    <DialogTrigger asChild>
                      <Button variant="outline">
                        <Download className="h-4 w-4 mr-2" />
                        PDF
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Export to PDF</DialogTitle>
                        <DialogDescription>
                          Enter the movie/project name for the breakdown report.
                        </DialogDescription>
                      </DialogHeader>
                      <div className="py-4">
                        <Label htmlFor="movie-name">Movie/Project Name</Label>
                        <Input
                          id="movie-name"
                          value={movieName}
                          onChange={(e) => setMovieName(e.target.value)}
                          placeholder="Enter movie name..."
                          className="mt-2"
                        />
                      </div>
                      <DialogFooter>
                        <Button variant="outline" onClick={() => setShowPdfDialog(false)}>
                          Cancel
                        </Button>
                        <Button 
                          onClick={() => {
                            exportToPDF(movieName || 'Untitled Project');
                            setShowPdfDialog(false);
                          }}
                        >
                          <Download className="h-4 w-4 mr-2" />
                          Export PDF
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </div>
              </div>

              {/* Statistics Overview */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                <Card>
                  <CardContent className="pt-6">
                    <div className="text-2xl font-bold">{selectedBreakdown.statistics?.total_scenes || 0}</div>
                    <div className="text-sm text-muted-foreground">Scenes</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="pt-6">
                    <div className="text-2xl font-bold">{selectedBreakdown.statistics?.total_characters || 0}</div>
                    <div className="text-sm text-muted-foreground">Characters</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="pt-6">
                    <div className="text-2xl font-bold">{selectedBreakdown.statistics?.total_locations || 0}</div>
                    <div className="text-sm text-muted-foreground">
                        {selectedBreakdown.script_type === 'animation' ? 'Environments' : 'Locations'}
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="pt-6">
                    <div className="text-2xl font-bold">{(selectedBreakdown.statistics?.total_pages || 0).toFixed(1)}</div>
                    <div className="text-sm text-muted-foreground">Pages</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="pt-6">
                    <div className="text-2xl font-bold">
                        {(selectedBreakdown.wardrobe || []).reduce((total, w) => {
                            const items = w.items;
                            if (Array.isArray(items)) return total + items.length;
                            if (typeof items === 'string') return total + 1;
                            return total;
                        }, 0)}
                    </div>
                    <div className="text-sm text-muted-foreground">Costumes</div>
                  </CardContent>
                </Card>
              </div>

              {/* Characters */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Users className="h-5 w-5" />
                    Characters ({selectedBreakdown.characters.length})
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    {selectedBreakdown.characters.map((char, idx) => (
                      <div key={idx} className="flex items-center justify-between p-3 border rounded-lg">
                        <div className="flex items-center gap-3">
                          <div>
                            <div className="font-medium">{char.name}</div>
                            <div className="text-sm text-muted-foreground">
                              {char.type} • {char.scene_count} scenes
                            </div>
                          </div>
                        </div>
                        <Badge variant={char.type === 'main' ? 'default' : 'secondary'}>
                          {char.type}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {/* Locations */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <MapPin className="h-5 w-5" />
                    {selectedBreakdown.script_type === 'animation' ? 'Environments / Backgrounds' : 'Locations'} ({selectedBreakdown.locations.length})
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {(selectedBreakdown.locations || []).map((loc, idx) => (
                      <div key={idx} className="p-3 border rounded-lg">
                        <div className="font-medium">{loc.name}</div>
                        <div className="text-sm text-muted-foreground">
                          {loc.int_ext || 'N/A'} • {Array.isArray(loc.time) ? loc.time.join(', ') : (loc.time || 'N/A')} • {(loc.scenes || []).length} scenes
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {/* Props */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Wrench className="h-5 w-5" />
                    Props ({(selectedBreakdown.props || []).length})
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex flex-wrap gap-2">
                    {(selectedBreakdown.props || []).map((prop, idx) => (
                      <Badge key={idx} variant="outline">
                        {prop.name} {prop.quantity && `(${prop.quantity})`}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {/* Wardrobe */}
              {(selectedBreakdown.wardrobe || []).length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Shirt className="h-5 w-5" />
                      Wardrobe
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      {(selectedBreakdown.wardrobe || []).map((w, idx) => (
                        <div key={idx} className="p-3 border rounded-lg">
                          <div className="font-medium">{w.character}</div>
                          <div className="text-sm text-muted-foreground">
                            {(w.items || []).join(', ')} • {w.changes || 0} changes
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* VFX */}
              {(selectedBreakdown.vfx_requirements || []).length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Sparkles className="h-5 w-5" />
                      {selectedBreakdown.script_type === 'animation' ? 'Animation Assets & Rigging' : 'VFX Requirements'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      {(selectedBreakdown.vfx_requirements || []).map((vfx, idx) => (
                        <div key={idx} className="flex items-center justify-between p-3 border rounded-lg">
                          <div>
                            <div className="font-medium">{vfx.type}</div>
                            <div className="text-sm text-muted-foreground">
                              Scenes: {(vfx.scenes || []).join(', ')}
                            </div>
                          </div>
                          <Badge variant={
                            vfx.complexity === 'high' ? 'destructive' : 
                            vfx.complexity === 'medium' ? 'default' : 'secondary'
                          }>
                            {vfx.complexity}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Production Requirements */}
              {selectedBreakdown.production_requirements && (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Clapperboard className="h-5 w-5" />
                      Production Requirements
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {(selectedBreakdown.production_requirements?.stunts || []).length > 0 && (
                        <div>
                          <div className="font-medium mb-2">Stunts</div>
                          <div className="text-sm text-muted-foreground">
                            {(selectedBreakdown.production_requirements?.stunts || []).join(', ')}
                          </div>
                        </div>
                      )}
                      {(selectedBreakdown.production_requirements?.vehicles || []).length > 0 && (
                        <div>
                          <div className="font-medium mb-2">Vehicles</div>
                          <div className="text-sm text-muted-foreground">
                            {(selectedBreakdown.production_requirements?.vehicles || []).join(', ')}
                          </div>
                        </div>
                      )}
                      {(selectedBreakdown.production_requirements?.animals || []).length > 0 && (
                        <div>
                          <div className="font-medium mb-2">Animals</div>
                          <div className="text-sm text-muted-foreground">
                            {(selectedBreakdown.production_requirements?.animals || []).join(', ')}
                          </div>
                        </div>
                      )}
                      {(selectedBreakdown.production_requirements?.children || 0) > 0 && (
                        <div>
                          <div className="font-medium mb-2">Children</div>
                          <div className="text-sm text-muted-foreground">
                            {selectedBreakdown.production_requirements?.children || 0} required
                          </div>
                        </div>
                      )}
                      {(selectedBreakdown.production_requirements?.special_equipment || []).length > 0 && (
                        <div>
                          <div className="font-medium mb-2">Special Equipment</div>
                          <div className="text-sm text-muted-foreground">
                            {(selectedBreakdown.production_requirements?.special_equipment || []).join(', ')}
                          </div>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function ScriptBreakdown() {
  return (
    <ProtectedRoute loadingText="Loading script breakdown...">
      <ScriptBreakdownContent />
    </ProtectedRoute>
  );
}
