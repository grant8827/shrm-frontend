import React, { useState, useEffect } from 'react';
import {
  Box,
  Grid,
  Card,
  CardContent,
  CardActions,
  Typography,
  Button,
  IconButton,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  MenuItem,
  List,
  ListItem,
  ListItemText,
  ListItemAvatar,
  Avatar,
  Divider,
  Tab,
  Tabs,
  Alert,
  CircularProgress,
  Tooltip,
  Paper,
  FormControl,
  InputLabel,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
} from '@mui/material';
import {
  VideoCall,
  Add,
  Schedule,
  People,
  History,
  PlayArrow,
  Edit,
  Delete,
  ContentCopy,
  AccessTime,
  CalendarMonth,
  Person,
  EventAvailable,
  Pending,
  CheckCircle,
  Cancel,
  Transcribe,
  RecordVoiceOver,
  Warning,
} from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useNotification } from '../../contexts/NotificationContext';
import { apiClient } from '../../services/apiClient';
import { format, parseISO } from 'date-fns';
import EmergencySessionDialog from '../../components/Telehealth/EmergencySessionDialog';

interface TelehealthSession {
  id: string;
  title: string;
  patient: {
    id: string;
    name: string;
    avatar?: string;
  };
  therapist: {
    id: string;
    name: string;
  };
  scheduledAt: string;
  duration: number;
  status: 'scheduled' | 'waiting_room' | 'connecting' | 'active' | 'on_hold' | 'ended' | 'cancelled' | 'failed';
  isEmergency: boolean;
  isRecurring: boolean;
  sessionUrl?: string;
  hasRecording: boolean;
  hasTranscript: boolean;
  notes?: string;
}

interface SavedTranscriptEntry {
  speakerName: string;
  speakerRole: 'therapist' | 'patient' | 'participant';
  text: string;
  timestamp: number;
}

interface SavedTranscript {
  id: string;
  session: string;
  session_title: string;
  session_time: string;
  patient_name: string;
  therapist_name: string;
  entries: SavedTranscriptEntry[];
  created_at: string;
}

interface TabPanelProps {
  children?: React.ReactNode;
  index: number;
  value: number;
}

function TabPanel(props: TabPanelProps) {
  const { children, value, index, ...other } = props;
  return (
    <div hidden={value !== index} {...other}>
      {value === index && <Box sx={{ py: 3 }}>{children}</Box>}
    </div>
  );
}

const TelehealthDashboard: React.FC = () => {
  const navigate = useNavigate();
  const { state } = useAuth();
  const { showSuccess, showError } = useNotification();
  const user = state.user;

  const [tabValue, setTabValue] = useState(0);
  const [sessions, setSessions] = useState<TelehealthSession[]>([]);
  const [loading, setLoading] = useState(false);
  const [openNewSessionDialog, setOpenNewSessionDialog] = useState(false);
  const [openEmergencyDialog, setOpenEmergencyDialog] = useState(false);
  const [patients, setPatients] = useState<any[]>([]);

  // Transcript state
  const [transcripts, setTranscripts] = useState<SavedTranscript[]>([]);
  const [loadingTranscripts, setLoadingTranscripts] = useState(false);
  const [selectedTranscript, setSelectedTranscript] = useState<SavedTranscript | null>(null);

  // New session form state
  const [newSession, setNewSession] = useState({
    title: '',
    patientId: '',
    scheduledAt: '',
    duration: 30,
    notes: '',
  });

  // Load sessions and patients on mount, then poll sessions every 30 s for real-time card updates
  useEffect(() => {
    void loadSessions();
    void loadPatients();
    const interval = setInterval(() => { void loadSessions(); }, 30_000);
    return () => clearInterval(interval);
  }, []);

  // Load transcripts when the Transcripts tab becomes active, then poll every 30 s
  useEffect(() => {
    if (tabValue !== 4) return;
    void loadTranscripts();
    const interval = setInterval(() => { void loadTranscripts(); }, 30_000);
    return () => clearInterval(interval);
  }, [tabValue]);

  const loadTranscripts = async () => {
    setLoadingTranscripts(true);
    try {
      const response = await apiClient.get('/api/telehealth/sessions/transcripts');
      setTranscripts(Array.isArray(response.data) ? response.data : []);
    } catch (err) {
      console.error('Failed to load transcripts:', err);
    } finally {
      setLoadingTranscripts(false);
    }
  };

  const getSpeakerStyle = (
    role: string
  ): { label: string; color: 'primary' | 'success' | 'default'; bg: string; borderColor: string } => {
    if (role === 'therapist') return { label: 'Therapist', color: 'primary', bg: '#e3f2fd', borderColor: '#1976d2' };
    if (role === 'client') return { label: 'Client', color: 'success', bg: '#e8f5e9', borderColor: '#388e3c' };
    return { label: 'Participant', color: 'default', bg: '#f5f5f5', borderColor: '#9e9e9e' };
  };

  const formatTimestamp = (ms: number): string => {
    const totalSec = Math.floor(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const loadPatients = async () => {
    try {
      const response = await apiClient.get('/api/patients/');
      const list = response.data?.results || response.data || [];
      setPatients(list);
    } catch (error) {
      console.error('Failed to load patients:', error);
    }
  };

  const loadSessions = async () => {
    setLoading(true);
    try {
      // Fetch sessions from real API
      let response;
      try {
        response = await apiClient.get('/api/telehealth/sessions');
      } catch (error: any) {
        throw error;
      }
      
      console.log('Sessions response:', response);
      
      const sessionData = response.data?.results || response.data || [];
      console.log('Session data:', sessionData);
      
      // Transform backend data to frontend format
      const transformedSessions: TelehealthSession[] = sessionData.map((session: any) => ({
        id: session.id,
        title: session.title,
        patient: {
          id: session.patient,
          name: session.patient_details 
            ? `${session.patient_details.first_name || ''} ${session.patient_details.last_name || ''}`.trim()
            : 'Unknown Client',
          avatar: undefined
        },
        therapist: {
          id: session.therapist,
          name: session.therapist_details
            ? `${session.therapist_details.first_name || ''} ${session.therapist_details.last_name || ''}`.trim()
            : 'Unknown Therapist'
        },
        scheduledAt: session.scheduled_at,
        duration: session.duration,
        status: session.status,
        isEmergency: session.is_emergency || false,
        isRecurring: Boolean(session.is_recurring),
        sessionUrl: session.session_url,
        hasRecording: session.has_recording,
        hasTranscript: session.has_transcript,
        notes: session.notes
      }));
      
      console.log('Transformed sessions:', transformedSessions);
      setSessions(transformedSessions);
    } catch (error: any) {
      console.error('Failed to load sessions:', error);
      console.error('Error response:', error.response);
      showError('Failed to load sessions');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateSession = async () => {
    try {
      // Validate form
      if (!newSession.patientId) {
        showError('Please select a client');
        return;
      }

      // Create session via API
      const sessionData = {
        patientId: newSession.patientId,
        scheduledDuration: newSession.duration,
      };

      await apiClient.post('/api/telehealth/sessions', sessionData);
      
      showSuccess('Telehealth session scheduled successfully');
      setOpenNewSessionDialog(false);
      
      // Reset form
      setNewSession({
        title: '',
        patientId: '',
        scheduledAt: '',
        duration: 30,
        notes: '',
      });
      
      // Reload sessions
      await loadSessions();
    } catch (error: any) {
      console.error('Failed to create session:', error);
      const errorMsg = error.response?.data?.scheduled_at?.[0] || 
                       error.response?.data?.detail ||
                       'Failed to create session';
      showError(errorMsg);
    }
  };

  const handleJoinSession = async (sessionId: string) => {
    try {
      await apiClient.post(`/api/telehealth/sessions/${sessionId}/join`);
      navigate(`/telehealth/session/${sessionId}`);
    } catch (err) {
      console.error('Could not join session:', err);
      const response = (err as { response?: { status?: number; data?: { error?: string } } })?.response;
      if (!response) {
        showError('We could not reach the server. Check your internet connection and try again.');
      } else if (response.status && response.status < 500 && response.data?.error) {
        showError(response.data.error);
        void loadSessions();
      } else {
        showError('You could not join this session. Please try again.');
      }
    }
  };

  const handleOpenTranscriptsPage = (sessionId?: string) => {
    if (sessionId) {
      navigate(`/telehealth/transcripts?sessionId=${encodeURIComponent(sessionId)}`);
      return;
    }
    navigate('/telehealth/transcripts');
  };

  const handleCopySessionLink = (session: TelehealthSession) => {
    const link = session.sessionUrl || `${window.location.origin}/telehealth/session/${session.id}`;
    navigator.clipboard.writeText(link);
    showSuccess('Session link copied to clipboard');
  };

  const handleDeleteSession = async (sessionId: string) => {
    if (!window.confirm('Are you sure you want to cancel this session?')) {
      return;
    }
    
    try {
      await apiClient.delete(`/api/telehealth/sessions/${sessionId}`);
      showSuccess('Session cancelled successfully');
      await loadSessions();
    } catch (error) {
      console.error('Failed to cancel session:', error);
      showError('Failed to cancel session');
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'scheduled': return 'info';
      case 'active': return 'success';
      case 'ended': return 'default';
      case 'cancelled': return 'error';
      default: return 'default';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'scheduled': return <Pending />;
      case 'active': return <PlayArrow />;
      case 'ended': return <CheckCircle />;
      case 'cancelled': return <Cancel />;
      default: return null;
    }
  };

  const clinicDateKey = (date: Date | string): string =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(date));
  const todayKey = clinicDateKey(new Date());
  const isCurrentOrFutureClinicDay = (session: TelehealthSession) => clinicDateKey(session.scheduledAt) >= todayKey;
  const isPastClinicDay = (session: TelehealthSession) => clinicDateKey(session.scheduledAt) < todayKey;
  // Why a session can no longer be joined, or null when it still can.
  const closedLabel = (session: TelehealthSession): string | null => {
    if (session.status === 'cancelled') return 'Cancelled';
    if (!isPastClinicDay(session)) return null;
    return session.status === 'ended' ? 'Completed' : 'Expired';
  };
  const scheduledSessions = sessions
    .filter((session) => ['scheduled', 'active', 'ended'].includes(session.status))
    .filter(isCurrentOrFutureClinicDay)
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
  const recurringKeys = new Set<string>();
  const upcomingSessions = scheduledSessions.filter((session) => {
    if (!session.isRecurring) return true;
    const key = `${session.patient.id}:${session.therapist.id}`;
    if (recurringKeys.has(key)) return false;
    recurringKeys.add(key);
    return true;
  });
  const completedSessions = sessions
    .filter((session) => session.status === 'ended' && isPastClinicDay(session))
    .sort((a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime());
  const emergencySessions = sessions.filter(s => s.isEmergency);

  return (
    <Box sx={{ p: 3 }}>
      {/* Header */}
      <Box sx={{ mb: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Box>
          <Typography variant="h4" gutterBottom>
            Telehealth Dashboard
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {user?.role === 'client' 
              ? 'View your scheduled telehealth sessions'
              : 'Manage video sessions, recordings, and transcripts'
            }
          </Typography>
        </Box>
        {/* Only show New Session and Emergency Session buttons for admin, therapist, and staff */}
        {user && ['admin', 'therapist', 'staff'].includes(user.role) && (
          <Box sx={{ display: 'flex', gap: 2 }}>
            <Button
              variant="outlined"
              color="error"
              startIcon={<Warning />}
              onClick={() => setOpenEmergencyDialog(true)}
              size="large"
            >
              Emergency Session
            </Button>
            <Button
              variant="contained"
              startIcon={<Add />}
              onClick={() => setOpenNewSessionDialog(true)}
              size="large"
            >
              New Session
            </Button>
          </Box>
        )}
      </Box>

      {/* Stats Cards */}
      <Grid container spacing={3} sx={{ mb: 4 }}>
        <Grid item xs={12} md={3}>
          <Card>
            <CardContent>
              <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
                <EventAvailable color="primary" sx={{ mr: 1 }} />
                <Typography variant="h6">{upcomingSessions.length}</Typography>
              </Box>
              <Typography color="text.secondary" variant="body2">
                Upcoming Sessions
              </Typography>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={12} md={3}>
          <Card>
            <CardContent>
              <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
                <CheckCircle color="success" sx={{ mr: 1 }} />
                <Typography variant="h6">{completedSessions.length}</Typography>
              </Box>
              <Typography color="text.secondary" variant="body2">
                Completed Sessions
              </Typography>
              {user && ['admin', 'therapist'].includes(user.role) && (
                <Button
                  size="small"
                  variant="text"
                  startIcon={<Transcribe />}
                  onClick={() => handleOpenTranscriptsPage()}
                  sx={{ mt: 1, px: 0 }}
                >
                  Transcripts
                </Button>
              )}
            </CardContent>
          </Card>
        </Grid>
        {user && ['admin', 'therapist'].includes(user.role) && (
          <Grid item xs={12} md={3}>
            <Card>
              <CardContent>
                <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
                  <Transcribe color="info" sx={{ mr: 1 }} />
                  <Typography variant="h6">
                    {sessions.filter(s => s.hasTranscript).length}
                  </Typography>
                </Box>
                <Typography color="text.secondary" variant="body2">
                  Transcripts Available
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        )}
        {user && ['admin', 'therapist', 'staff'].includes(user.role) && (
          <Grid item xs={12} md={3}>
            <Card>
              <CardContent>
                <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
                  <RecordVoiceOver color="warning" sx={{ mr: 1 }} />
                  <Typography variant="h6">
                    {sessions.filter(s => s.hasRecording).length}
                  </Typography>
                </Box>
                <Typography color="text.secondary" variant="body2">
                  Recordings Saved
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        )}
      </Grid>

      {/* Tabs */}
      <Paper sx={{ mb: 3 }}>
        <Tabs value={tabValue} onChange={(_e, v) => setTabValue(v)} variant="scrollable" scrollButtons="auto">
          <Tab icon={<Schedule />} label="Upcoming" iconPosition="start" />
          <Tab icon={<History />} label="Past Sessions" iconPosition="start" />
          <Tab icon={<Warning />} label="Emergency Session" iconPosition="start" />
          <Tab icon={<People />} label="All Sessions" iconPosition="start" />
          {user && ['admin', 'therapist'].includes(user.role) && (
            <Tab icon={<Transcribe />} label="Transcripts" iconPosition="start" />
          )}
        </Tabs>
      </Paper>

      {/* Tab Panels */}
      <TabPanel value={tabValue} index={0}>
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        ) : upcomingSessions.length === 0 ? (
          <Alert severity="info">No upcoming sessions scheduled</Alert>
        ) : (
          <Grid container spacing={3}>
            {upcomingSessions.map((session) => (
              <Grid item xs={12} md={6} lg={4} key={session.id}>
                <Card elevation={2} sx={session.isEmergency ? { borderLeft: 4, borderColor: 'error.main' } : {}}>
                  <CardContent>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 2 }}>
                      <Typography variant="h6" noWrap>
                        {session.title}
                      </Typography>
                      <Box sx={{ display: 'flex', gap: 1 }}>
                        {session.isEmergency && (
                          <Chip
                            icon={<Warning />}
                            label="Emergency"
                            color="error"
                            size="small"
                          />
                        )}
                        <Chip
                          icon={getStatusIcon(session.status) || undefined}
                          label={session.status}
                          color={getStatusColor(session.status) as any}
                          size="small"
                        />
                      </Box>
                    </Box>

                    <Box sx={{ mb: 2 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
                        <Person fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />
                        <Typography variant="body2">
                          {user?.id === session.patient.id 
                            ? `Therapist: ${session.therapist.name}`
                            : `Patient: ${session.patient.name}`
                          }
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
                        <CalendarMonth fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />
                        <Typography variant="body2">
                          {format(parseISO(session.scheduledAt), 'PPp')}
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'center' }}>
                        <AccessTime fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />
                        <Typography variant="body2">{session.duration} minutes</Typography>
                      </Box>
                    </Box>

                    {user && ['admin', 'therapist', 'staff'].includes(user.role) && (
                      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                        {session.hasRecording && (
                          <Chip label="Recording" size="small" color="success" variant="outlined" />
                        )}
                        {session.hasTranscript && (
                          <Chip label="Transcript" size="small" color="info" variant="outlined" />
                        )}
                      </Box>
                    )}
                  </CardContent>

                  <CardActions sx={{ justifyContent: 'space-between', px: 2, pb: 2 }}>
                    <Box>
                      <Tooltip title="Copy session link">
                        <IconButton size="small" onClick={() => handleCopySessionLink(session)}>
                          <ContentCopy fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Edit session">
                        <IconButton size="small">
                          <Edit fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Delete session">
                        <IconButton
                          size="small"
                          color="error"
                          onClick={() => handleDeleteSession(session.id)}
                        >
                          <Delete fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Box>
                    <Button
                      variant="contained"
                      startIcon={<VideoCall />}
                      onClick={() => handleJoinSession(session.id)}
                      size="small"
                    >
                      Join
                    </Button>
                  </CardActions>
                </Card>
              </Grid>
            ))}
          </Grid>
        )}
      </TabPanel>

      <TabPanel value={tabValue} index={1}>
        {completedSessions.length === 0 ? (
          <Alert severity="info">No completed sessions</Alert>
        ) : (
          <Grid container spacing={3}>
            {completedSessions.map((session) => (
              <Grid item xs={12} md={6} lg={4} key={session.id}>
                <Card elevation={2}>
                  <CardContent>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 2 }}>
                      <Typography variant="h6" noWrap>
                        {session.title}
                      </Typography>
                      <Chip
                        icon={<CheckCircle />}
                        label="Completed"
                        color="success"
                        size="small"
                      />
                    </Box>

                    <Box sx={{ mb: 2 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
                        <Person fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />
                        <Typography variant="body2">
                          {user?.id === session.patient.id 
                            ? `Therapist: ${session.therapist.name}`
                            : `Patient: ${session.patient.name}`
                          }
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
                        <CalendarMonth fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />
                        <Typography variant="body2">
                          {format(parseISO(session.scheduledAt), 'PPp')}
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'center' }}>
                        <AccessTime fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />
                        <Typography variant="body2">{session.duration} minutes</Typography>
                      </Box>
                    </Box>

                    {session.notes && (
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                        {session.notes}
                      </Typography>
                    )}

                    {user && ['admin', 'therapist', 'staff'].includes(user.role) && (
                      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                        {session.hasRecording && (
                          <Chip label="Recording Available" size="small" color="success" />
                        )}
                        {session.hasTranscript && (
                          <Chip label="Transcript Available" size="small" color="info" />
                        )}
                      </Box>
                    )}
                  </CardContent>

                  <CardActions sx={{ px: 2, pb: 2 }}>
                    <Button size="small" startIcon={<PlayArrow />}>
                      View Recording
                    </Button>
                    <Button
                      size="small"
                      startIcon={<Transcribe />}
                      onClick={() => handleOpenTranscriptsPage(session.id)}
                    >
                      View Transcript
                    </Button>
                  </CardActions>
                </Card>
              </Grid>
            ))}
          </Grid>
        )}
      </TabPanel>

      <TabPanel value={tabValue} index={2}>
        {emergencySessions.length === 0 ? (
          <Alert severity="info">No emergency sessions</Alert>
        ) : (
          <Grid container spacing={3}>
            {emergencySessions.map((session) => (
              <Grid item xs={12} md={6} lg={4} key={session.id}>
                <Card elevation={2} sx={{ borderLeft: 4, borderColor: 'error.main' }}>
                  <CardContent>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 2 }}>
                      <Typography variant="h6" noWrap>
                        {session.title}
                      </Typography>
                      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                        <Chip
                          icon={<Warning />}
                          label="Emergency"
                          color="error"
                          size="small"
                        />
                        <Chip
                          icon={getStatusIcon(session.status) || undefined}
                          label={session.status}
                          color={getStatusColor(session.status) as any}
                          size="small"
                        />
                      </Box>
                    </Box>

                    <Box sx={{ mb: 2 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
                        <Person fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />
                        <Typography variant="body2">
                          {user?.id === session.patient.id 
                            ? `Therapist: ${session.therapist.name}`
                            : `Patient: ${session.patient.name}`
                          }
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
                        <CalendarMonth fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />
                        <Typography variant="body2">
                          {format(parseISO(session.scheduledAt), 'PPp')}
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'center' }}>
                        <AccessTime fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />
                        <Typography variant="body2">{session.duration} minutes</Typography>
                      </Box>
                    </Box>

                    {user && ['admin', 'therapist', 'staff'].includes(user.role) && (
                      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                        {session.hasRecording && (
                          <Chip label="Recording" size="small" color="success" variant="outlined" />
                        )}
                        {session.hasTranscript && (
                          <Chip label="Transcript" size="small" color="info" variant="outlined" />
                        )}
                      </Box>
                    )}
                  </CardContent>

                  <CardActions sx={{ justifyContent: 'space-between', px: 2, pb: 2 }}>
                    <Box>
                      <Tooltip title="Copy session link">
                        <IconButton size="small" onClick={() => handleCopySessionLink(session)}>
                          <ContentCopy fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      {user && ['admin', 'therapist', 'staff'].includes(user.role) && (
                        <>
                          <Tooltip title="Edit session">
                            <IconButton size="small">
                              <Edit fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Delete session">
                            <IconButton
                              size="small"
                              color="error"
                              onClick={() => handleDeleteSession(session.id)}
                            >
                              <Delete fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </>
                      )}
                    </Box>
                    {closedLabel(session) ? (
                      <Chip label={closedLabel(session)} size="small" />
                    ) : (
                      <Button
                        variant="contained"
                        color="error"
                        startIcon={<VideoCall />}
                        onClick={() => handleJoinSession(session.id)}
                        size="small"
                      >
                        Join
                      </Button>
                    )}
                  </CardActions>
                </Card>
              </Grid>
            ))}
          </Grid>
        )}
      </TabPanel>

      <TabPanel value={tabValue} index={3}>
        <List>
          {sessions.map((session, index) => (
            <React.Fragment key={session.id}>
              <ListItem
                secondaryAction={
                  <Box sx={{ display: 'flex', gap: 1 }}>
                    {closedLabel(session) ? (
                      <Chip label={closedLabel(session)} size="small" />
                    ) : (
                      <Button
                        variant="outlined"
                        size="small"
                        startIcon={<VideoCall />}
                        onClick={() => handleJoinSession(session.id)}
                      >
                        Join
                      </Button>
                    )}
                  </Box>
                }
              >
                <ListItemAvatar>
                  <Avatar>
                    <VideoCall />
                  </Avatar>
                </ListItemAvatar>
                <ListItemText
                  primary={
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      {session.title}
                      {session.isEmergency && (
                        <Chip
                          icon={<Warning />}
                          label="Emergency"
                          size="small"
                          color="error"
                        />
                      )}
                      <Chip
                        label={session.status}
                        size="small"
                        color={getStatusColor(session.status) as any}
                      />
                    </Box>
                  }
                  secondary={
                    <>
                      {session.patient.name} •{' '}
                      {format(parseISO(session.scheduledAt), 'PPp')} •{' '}
                      {session.duration} min
                    </>
                  }
                />
              </ListItem>
              {index < sessions.length - 1 && <Divider />}
            </React.Fragment>
          ))}
        </List>
      </TabPanel>

      {/* Transcripts Tab */}
      <TabPanel value={tabValue} index={4}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
          <Typography variant="body2" color="text.secondary">
            Auto-refreshes every 30 seconds. New transcripts appear automatically after a session ends.
          </Typography>
          <Button
            size="small"
            variant="outlined"
            startIcon={loadingTranscripts ? <CircularProgress size={14} /> : <Transcribe />}
            onClick={() => void loadTranscripts()}
            disabled={loadingTranscripts}
          >
            Refresh
          </Button>
        </Box>
        {loadingTranscripts && transcripts.length === 0 ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        ) : (
          <TableContainer component={Paper}>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Patient</TableCell>
                  <TableCell>Session</TableCell>
                  <TableCell>Date</TableCell>
                  <TableCell>Therapist</TableCell>
                  <TableCell align="right">Action</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {transcripts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} align="center" sx={{ py: 6 }}>
                      <Typography color="text.secondary">No transcripts saved yet</Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  transcripts.map((row) => (
                    <TableRow key={row.id} hover>
                      <TableCell>{row.patient_name}</TableCell>
                      <TableCell>{row.session_title}</TableCell>
                      <TableCell>
                        {row.session_time
                          ? format(parseISO(row.session_time), 'PPp')
                          : format(parseISO(row.created_at), 'PPp')}
                      </TableCell>
                      <TableCell>{row.therapist_name}</TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          variant="contained"
                          startIcon={<Transcribe />}
                          onClick={() => setSelectedTranscript(row)}
                        >
                          View
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </TabPanel>

      {/* Transcript Viewer Dialog */}
      <Dialog
        open={Boolean(selectedTranscript)}
        onClose={() => setSelectedTranscript(null)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle>
          <Box>
            <Typography variant="h6">{selectedTranscript?.session_title}</Typography>
            <Typography variant="body2" color="text.secondary">
              {selectedTranscript?.patient_name} &bull; Therapist: {selectedTranscript?.therapist_name}
              {selectedTranscript?.session_time
                ? ` • ${format(parseISO(selectedTranscript.session_time), 'PPp')}`
                : ''}
            </Typography>
            <Box display="flex" gap={1} mt={0.5}>
              <Chip label="Therapist" color="primary" size="small" />
              <Typography variant="caption" sx={{ lineHeight: '22px' }}>= Therapist speech</Typography>
              <Chip label="Client" color="success" size="small" sx={{ ml: 1 }} />
              <Typography variant="caption" sx={{ lineHeight: '22px' }}>= Client speech</Typography>
            </Box>
          </Box>
        </DialogTitle>
        <DialogContent dividers>
          {selectedTranscript && selectedTranscript.entries.length > 0 ? (
            <Box>
              {selectedTranscript.entries.map((entry, i) => {
                const style = getSpeakerStyle(entry.speakerRole);
                return (
                  <Box
                    key={i}
                    sx={{
                      mb: 1.5, p: 1.5, borderRadius: 2,
                      backgroundColor: style.bg,
                      borderLeft: 4,
                      borderColor: style.borderColor,
                    }}
                  >
                    <Box display="flex" alignItems="center" gap={1} mb={0.5}>
                      <Chip label={style.label} size="small" color={style.color} sx={{ fontWeight: 700, minWidth: 80 }} />
                      <Typography variant="caption" fontWeight={600}>{entry.speakerName}</Typography>
                      {entry.timestamp > 0 && (
                        <Typography variant="caption" color="text.secondary">
                          {formatTimestamp(entry.timestamp)}
                        </Typography>
                      )}
                    </Box>
                    <Typography variant="body1" sx={{ pl: 1, lineHeight: 1.7 }}>
                      {entry.text}
                    </Typography>
                  </Box>
                );
              })}
            </Box>
          ) : (
            <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 4 }}>
              No transcript entries available for this session.
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSelectedTranscript(null)}>Close</Button>
        </DialogActions>
      </Dialog>

      {/* New Session Dialog */}
      <Dialog
        open={openNewSessionDialog}
        onClose={() => setOpenNewSessionDialog(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Schedule New Telehealth Session</DialogTitle>
        <DialogContent>
          <Box sx={{ pt: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <TextField
              label="Session Title"
              value={newSession.title}
              onChange={(e) => setNewSession({ ...newSession, title: e.target.value })}
              fullWidth
              required
            />

            <FormControl fullWidth required>
              <InputLabel>Client</InputLabel>
              <Select
                value={newSession.patientId}
                onChange={(e) => setNewSession({ ...newSession, patientId: e.target.value })}
                label="Client"
              >
                {patients.map((patient) => (
                  <MenuItem key={patient.id} value={patient.id}>
                    {patient.first_name || patient.firstName || ''} {patient.last_name || patient.lastName || ''} ({patient.email})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <TextField
              label="Scheduled Date & Time"
              type="datetime-local"
              value={newSession.scheduledAt}
              onChange={(e) => setNewSession({ ...newSession, scheduledAt: e.target.value })}
              fullWidth
              required
              InputLabelProps={{ shrink: true }}
            />

            <FormControl fullWidth>
              <InputLabel>Duration (minutes)</InputLabel>
              <Select
                value={newSession.duration}
                onChange={(e) => setNewSession({ ...newSession, duration: Number(e.target.value) })}
                label="Duration (minutes)"
              >
                <MenuItem value={15}>15 minutes</MenuItem>
                <MenuItem value={30}>30 minutes</MenuItem>
                <MenuItem value={45}>45 minutes</MenuItem>
                <MenuItem value={50}>50 minutes</MenuItem>
                <MenuItem value={60}>60 minutes</MenuItem>
              </Select>
            </FormControl>

            <TextField
              label="Session Notes (Optional)"
              value={newSession.notes}
              onChange={(e) => setNewSession({ ...newSession, notes: e.target.value })}
              fullWidth
              multiline
              rows={3}
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpenNewSessionDialog(false)}>Cancel</Button>
          <Button variant="contained" onClick={handleCreateSession}>
            Create Session
          </Button>
        </DialogActions>
      </Dialog>

      {/* Emergency Session Dialog */}
      <EmergencySessionDialog
        open={openEmergencyDialog}
        onClose={() => setOpenEmergencyDialog(false)}
        onSessionCreated={(sessionId) => {
          showSuccess('Emergency session started. A join link is being emailed to the client.');
          navigate(`/telehealth/session/${sessionId}`);
        }}
      />
    </Box>
  );
};

export default TelehealthDashboard;
