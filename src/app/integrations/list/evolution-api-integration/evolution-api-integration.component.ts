import { Component, EventEmitter, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { LoggerService } from 'app/services/logger/logger.service';
import { AppConfigService } from 'app/services/app-config.service';

@Component({
  selector: 'evolution-api-integration',
  templateUrl: './evolution-api-integration.component.html',
  styleUrls: ['./evolution-api-integration.component.scss']
})
export class EvolutionApiIntegrationComponent implements OnInit, OnDestroy {

  @Input() integration: any;
  @Output() onUpdateIntegration = new EventEmitter;
  @Output() onDeleteIntegration = new EventEmitter;

  instanceName: string = '';
  phoneNumber: string = '';

  qrCodeBase64: string = null;
  connectionState: string = null; // null | 'created' | 'connecting' | 'open' | 'close'
  errorMessage: string = null;
  loading: boolean = false;

  private pollTimer: any = null;
  private serverBaseUrl: string = '';

  constructor(
    private http: HttpClient,
    private logger: LoggerService,
    private appConfigService: AppConfigService
  ) {}

  ngOnInit(): void {
    this.logger.log('[INT-EvoAPI] integration (oninit)', this.integration);
    const config = this.appConfigService.getConfig();
    this.serverBaseUrl = config.SERVER_BASE_URL || config.apiUrl || '/api/';
    if (!this.serverBaseUrl.endsWith('/')) {
      this.serverBaseUrl += '/';
    }

    // Restore state from integration value if already saved
    if (this.integration && this.integration.value) {
      this.instanceName = this.integration.value.instanceName || '';
      this.phoneNumber = this.integration.value.number || '';
      if (this.instanceName) {
        this.checkStatus();
      }
    }
  }

  ngOnDestroy(): void {
    this.stopPolling();
  }

  createInstance() {
    if (!this.instanceName || !this.instanceName.trim()) {
      this.errorMessage = 'Nome da instância é obrigatório';
      return;
    }

    this.errorMessage = null;
    this.qrCodeBase64 = null;
    this.connectionState = null;
    this.loading = true;

    const url = this.serverBaseUrl + 'modules/evolution-api/instances';
    const body: any = { instanceName: this.instanceName.trim() };
    if (this.phoneNumber && this.phoneNumber.trim()) {
      body.number = this.phoneNumber.trim();
    }

    const token = localStorage.getItem('tiledesk_token');
    const headers = new HttpHeaders({
      'Content-Type': 'application/json',
      'Authorization': token || ''
    });

    this.http.post<any>(url, body, { headers }).subscribe(
      (res) => {
        this.loading = false;
        this.logger.log('[INT-EvoAPI] Instance created', res);
        this.connectionState = 'created';

        // Extract QR code from response
        if (res.qrcode && res.qrcode.base64) {
          this.qrCodeBase64 = res.qrcode.base64;
        } else if (res.qrcode && res.qrcode.code) {
          // Some versions return code instead of base64
          this.refreshQrCode();
        } else {
          this.refreshQrCode();
        }

        // Save integration
        this.saveIntegration();

        // Start polling for connection
        this.startPolling();
      },
      (err) => {
        this.loading = false;
        this.logger.error('[INT-EvoAPI] Create error', err);
        const msg = (err.error && err.error.error) || err.message || 'Erro ao criar instância';
        this.errorMessage = msg;
      }
    );
  }

  refreshQrCode() {
    if (!this.instanceName) return;

    const url = this.serverBaseUrl + 'modules/evolution-api/instances/' + encodeURIComponent(this.instanceName) + '/qrcode';
    const token = localStorage.getItem('tiledesk_token');
    const headers = new HttpHeaders({ 'Authorization': token || '' });

    this.http.get<any>(url, { headers }).subscribe(
      (res) => {
        this.logger.log('[INT-EvoAPI] QR refreshed', res);
        if (res.base64) {
          this.qrCodeBase64 = res.base64;
        } else if (res.code) {
          // code is raw QR data — need to render it
          // For now store it; backend should ideally return base64
          this.qrCodeBase64 = null;
          this.logger.log('[INT-EvoAPI] Raw QR code received (no base64)');
        }
      },
      (err) => {
        this.logger.error('[INT-EvoAPI] QR refresh error', err);
      }
    );
  }

  checkStatus() {
    if (!this.instanceName) return;

    const url = this.serverBaseUrl + 'modules/evolution-api/instances/' + encodeURIComponent(this.instanceName) + '/status';
    const token = localStorage.getItem('tiledesk_token');
    const headers = new HttpHeaders({ 'Authorization': token || '' });

    this.http.get<any>(url, { headers }).subscribe(
      (res) => {
        this.logger.log('[INT-EvoAPI] Status', res);
        if (res.instance && res.instance.state) {
          this.connectionState = res.instance.state;
          if (this.connectionState === 'open') {
            this.qrCodeBase64 = null;
            this.stopPolling();
          }
        }
      },
      (err) => {
        this.logger.error('[INT-EvoAPI] Status error', err);
      }
    );
  }

  private startPolling() {
    this.stopPolling();
    this.pollTimer = setInterval(() => {
      this.checkStatus();
    }, 5000);
  }

  private stopPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  saveIntegration() {
    this.integration.value = {
      instanceName: this.instanceName.trim(),
      number: this.phoneNumber ? this.phoneNumber.trim() : null
    };
    this.onUpdateIntegration.emit({ integration: this.integration });
  }

  deleteIntegration() {
    this.stopPolling();
    this.onDeleteIntegration.emit(this.integration);
  }

  resetValues() {
    this.instanceName = '';
    this.phoneNumber = '';
    this.qrCodeBase64 = null;
    this.connectionState = null;
    this.errorMessage = null;
    this.stopPolling();
    this.integration.value = { instanceName: null, number: null };
  }
}
