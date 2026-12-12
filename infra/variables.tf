variable "kubeconfig_path" {
  description = "Path to the kubeconfig file"
  type        = string
  default     = "~/.kube/config"
}

variable "namespace" {
  description = "Kubernetes namespace"
  type        = string
  default     = "auto-repair-shop"
}

variable "app_image" {
  description = "Docker image for the application"
  type        = string
  default     = "auto-repair-shop-api:latest"
}

variable "db_password" {
  description = "PostgreSQL password"
  type        = string
  sensitive   = true
}

variable "jwt_secret" {
  description = "JWT secret key"
  type        = string
  sensitive   = true
}

variable "admin_password" {
  description = "Password of the seeded admin user"
  type        = string
  sensitive   = true
}

variable "app_replicas" {
  description = "Number of application replicas"
  type        = number
  default     = 2
}
